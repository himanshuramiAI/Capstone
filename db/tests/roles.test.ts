// T016: role and trigger enforcement against the real migration SQL, run on in-process Postgres (PGlite).
// Roles are exercised with SET ROLE from a superuser session; the same SQL also runs on the compose Postgres.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createMigratedPglite } from '../src/test-db.ts';

let db: PGlite;

const asRole = async <T>(role: string, fn: () => Promise<T>): Promise<T> => {
  await db.exec(`SET ROLE ${role}`);
  try {
    return await fn();
  } finally {
    await db.exec('RESET ROLE');
  }
};

const insertAudit = (seq: number, hash = 'a') =>
  db.query(
    `INSERT INTO audit_logs(complaint_id, seq, event_type, actor_type, actor_id, payload, occurred_at, prev_hash, hash)
     VALUES ('CMP-000001', $1, 'COMPLAINT_RECEIVED', 'SYSTEM', 'SYSTEM', '{}', now(), repeat('0',64), repeat($2,64))`,
    [seq, hash],
  );

beforeAll(async () => {
  db = await createMigratedPglite();
  await db.exec(`
    INSERT INTO customers VALUES ('C1','STANDARD','Synthetic One','K1','EMAIL','{}','{}','{}');
    INSERT INTO complaints(complaint_id, customer_id, channel, received_at, raw_text)
      VALUES ('CMP-000001','C1','EMAIL', now(), 'synthetic text');
    INSERT INTO ground_truth.expected(complaint_id) VALUES ('CMP-000001');
  `);
});

describe('audit_logs privileges and append-only trigger (data-model AuditLog.seq)', () => {
  it('audit_writer can INSERT and SELECT', async () => {
    await asRole('audit_writer', async () => {
      await insertAudit(1);
      expect((await db.query('SELECT 1 FROM audit_logs')).rows.length).toBe(1);
    });
  });

  it('audit_writer cannot UPDATE, DELETE or TRUNCATE (grants)', async () => {
    await asRole('audit_writer', async () => {
      await expect(db.query(`UPDATE audit_logs SET actor_id = 'x'`)).rejects.toThrow(/permission denied/i);
      await expect(db.query('DELETE FROM audit_logs')).rejects.toThrow(/permission denied/i);
      await expect(db.query('TRUNCATE audit_logs')).rejects.toThrow(/permission denied/i);
    });
  });

  it('app_rw holds INSERT and SELECT only on audit_logs', async () => {
    await asRole('app_rw', async () => {
      await expect(db.query(`UPDATE audit_logs SET actor_id = 'x'`)).rejects.toThrow(/permission denied/i);
      await expect(db.query('DELETE FROM audit_logs')).rejects.toThrow(/permission denied/i);
      await insertAudit(2, 'b');
    });
  });

  it('the trigger rejects UPDATE, DELETE and TRUNCATE even for the owner (superuser)', async () => {
    await expect(db.query(`UPDATE audit_logs SET actor_id = 'x'`)).rejects.toThrow(/append-only/i);
    await expect(db.query('DELETE FROM audit_logs')).rejects.toThrow(/append-only/i);
    await expect(db.query('TRUNCATE audit_logs')).rejects.toThrow(/append-only/i);
  });

  it('UNIQUE (complaint_id, seq) rejects a duplicate seq', async () => {
    await expect(insertAudit(1, 'c')).rejects.toThrow(/duplicate key|unique/i);
  });

  it('rejects a payload containing raw_text (data-model AuditLog.payload)', async () => {
    await expect(
      db.query(
        `INSERT INTO audit_logs(complaint_id, seq, event_type, actor_type, actor_id, payload, occurred_at, prev_hash, hash)
         VALUES ('CMP-000001', 9, 'AGENT_STARTED', 'AGENT', 'AGT-01', '{"raw_text":"x"}', now(), repeat('0',64), repeat('d',64))`,
      ),
    ).rejects.toThrow(/audit_logs_no_raw_text|check constraint/i);
  });
});

describe('other role boundaries', () => {
  it('mcp_ro cannot write any table', async () => {
    await asRole('mcp_ro', async () => {
      for (const t of [
        'complaints',
        'customers',
        'evidence_records',
        'audit_logs',
        'letters',
        'notifications',
        'complaint_markers',
        'precedents',
      ]) {
        await expect(db.query(`DELETE FROM ${t}`), t).rejects.toThrow(/permission denied/i);
      }
      await expect(
        db.query(`INSERT INTO customers VALUES ('C2','STANDARD','x','K','EMAIL','{}','{}','{}')`),
      ).rejects.toThrow(/permission denied/i);
    });
  });

  it('eval_ro is the only role that can read schema ground_truth', async () => {
    await asRole('eval_ro', async () => {
      expect((await db.query('SELECT complaint_id FROM ground_truth.expected')).rows.length).toBe(1);
    });
    for (const r of ['app_rw', 'mcp_ro', 'audit_writer']) {
      await asRole(r, async () => {
        await expect(db.query('SELECT 1 FROM ground_truth.expected'), r).rejects.toThrow(
          /permission denied/i,
        );
      });
    }
  });

  it('eval_ro writes nothing', async () => {
    await asRole('eval_ro', async () => {
      await expect(db.query(`DELETE FROM complaints`)).rejects.toThrow(/permission denied/i);
    });
  });

  it('complaint_markers and letters have no UPDATE or DELETE path for app_rw', async () => {
    await asRole('app_rw', async () => {
      await expect(db.query('UPDATE complaint_markers SET confidence = 1')).rejects.toThrow(
        /permission denied/i,
      );
      await expect(db.query('DELETE FROM complaint_markers')).rejects.toThrow(/permission denied/i);
      await expect(db.query(`UPDATE letters SET body = 'x'`)).rejects.toThrow(/permission denied/i);
      await expect(db.query('DELETE FROM review_actions')).rejects.toThrow(/permission denied/i);
    });
  });
});

describe('CHECK constraints and triggers from data-model.md', () => {
  it('rejects a priority downgrade and allows an upgrade', async () => {
    await db.exec(`UPDATE complaints SET priority = 'P3' WHERE complaint_id = 'CMP-000001'`);
    await db.exec(`UPDATE complaints SET priority = 'P1' WHERE complaint_id = 'CMP-000001'`);
    await expect(
      db.exec(`UPDATE complaints SET priority = 'P2' WHERE complaint_id = 'CMP-000001'`),
    ).rejects.toThrow(/never downgraded/i);
  });

  it('a non-empty p1_triggers requires P1 and only allowed values', async () => {
    await db.exec(`INSERT INTO complaints(complaint_id, customer_id, channel, received_at, raw_text, priority, p1_triggers)
                   VALUES ('CMP-000002','C1','EMAIL', now(), 't', 'P1', '{VULNERABILITY}')`);
    await expect(
      db.exec(`INSERT INTO complaints(complaint_id, customer_id, channel, received_at, raw_text, priority, p1_triggers)
               VALUES ('CMP-000003','C1','EMAIL', now(), 't', 'P2', '{LEGAL_THREAT}')`),
    ).rejects.toThrow(/p1_implies_priority/);
    await expect(
      db.exec(`INSERT INTO complaints(complaint_id, customer_id, channel, received_at, raw_text, priority, p1_triggers)
               VALUES ('CMP-000004','C1','EMAIL', now(), 't', 'P1', '{BOGUS}')`),
    ).rejects.toThrow(/p1_trigger_values/);
  });

  it('gate_reasons is empty if and only if route = STP', async () => {
    await expect(
      db.exec(
        `UPDATE complaints SET route = 'STP', gate_reasons = '{LOW_CONFIDENCE}' WHERE complaint_id = 'CMP-000002'`,
      ),
    ).rejects.toThrow(/gate_reasons_iff_hitl/);
    await expect(
      db.exec(`UPDATE complaints SET route = 'HITL', gate_reasons = '{}' WHERE complaint_id = 'CMP-000002'`),
    ).rejects.toThrow(/gate_reasons_iff_hitl/);
    await db.exec(
      `UPDATE complaints SET route = 'HITL', gate_reasons = '{VULNERABILITY}' WHERE complaint_id = 'CMP-000002'`,
    );
  });

  it('sentiment_label must agree with sentiment_score', async () => {
    await expect(
      db.exec(
        `UPDATE complaints SET sentiment_score = -0.25, sentiment_label = 'NEUTRAL' WHERE complaint_id = 'CMP-000001'`,
      ),
    ).rejects.toThrow(/sentiment_label/);
    await db.exec(
      `UPDATE complaints SET sentiment_score = -0.25, sentiment_label = 'NEGATIVE' WHERE complaint_id = 'CMP-000001'`,
    );
    await db.exec(
      `UPDATE complaints SET sentiment_score = 0.24, sentiment_label = 'NEUTRAL' WHERE complaint_id = 'CMP-000001'`,
    );
    await db.exec(
      `UPDATE complaints SET sentiment_score = 0.25, sentiment_label = 'POSITIVE' WHERE complaint_id = 'CMP-000001'`,
    );
  });

  it('total_redress must equal loss + D&I + interest; override needs a 20 character note', async () => {
    const ins = (id: string, total: string, over = 'NULL', note = 'NULL') =>
      db.exec(`INSERT INTO redress_decisions(decision_id, complaint_id, direct_loss, di_band, di_amount, interest_amount,
               total_redress, required_authority, override_of, override_note)
               VALUES ('${id}','CMP-000001', 35.00, 'MINOR', 25.00, 0, ${total}, 'TEAM_LEAD', ${over}, ${note})`);
    await ins('D1', '60.00');
    await expect(ins('D2', '61.00')).rejects.toThrow(/redress_total_check/);
    await expect(ins('D3', '60.00', `'D1'`, `'too short'`)).rejects.toThrow(/override_note_check/);
    await ins('D4', '60.00', `'D1'`, `'reviewer justified the change'`);
  });

  it('marker ids are VULN-01..VULN-13 with an allowed source', async () => {
    await db.exec(
      `INSERT INTO complaint_markers(complaint_id, marker_id, confidence, source) VALUES ('CMP-000001','VULN-05',0.9,'TRIAGE')`,
    );
    await expect(
      db.exec(
        `INSERT INTO complaint_markers(complaint_id, marker_id, confidence, source) VALUES ('CMP-000001','VULN-14',0.9,'TRIAGE')`,
      ),
    ).rejects.toThrow(/marker_id/);
    await expect(
      db.exec(
        `INSERT INTO complaint_markers(complaint_id, marker_id, confidence, source) VALUES ('CMP-000001','VULN-05',0.9,'TRIAGE')`,
      ),
    ).rejects.toThrow(/unique/i);
  });

  it('notifications must be simulated and precedents must be synthetic', async () => {
    await expect(
      db.exec(
        `INSERT INTO notifications VALUES ('N1','CMP-000001','LETTER_DISPATCH','EMAIL','ref',NULL,'k1','SIMULATED_SENT', false, now())`,
      ),
    ).rejects.toThrow(/simulated_only/);
    await expect(
      db.exec(
        `INSERT INTO precedents VALUES ('P1','t','DISP_1_5','DUPLICATE_CHARGES_FEES','UPHELD','f',1,'NONE',1,'{}', false,'d')`,
      ),
    ).rejects.toThrow(/synthetic_only/);
  });
});
