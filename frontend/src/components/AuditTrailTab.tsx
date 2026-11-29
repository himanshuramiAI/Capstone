'use client';
// Audit trail tab (T098): ordered events, event-type filter, csv export and the chain verification status from MCP-T04 `verify`.
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  InlineNotification,
  Select,
  SelectItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tag,
} from '@carbon/react';
import { AUDIT_EVENT_TYPES } from '@clearview/shared/enums';
import { api } from '../lib/api-client';
import { label } from '../lib/format';

export function AuditTrailTab({ complaintId, refreshKey }: { complaintId: string; refreshKey?: string }) {
  const [eventType, setEventType] = useState('');
  const q = useQuery({
    queryKey: ['audit', complaintId, eventType, refreshKey],
    queryFn: () => api.audit(complaintId, eventType || undefined),
  });
  const v = q.data?.verification;
  return (
    <div>
      <div className="cv-actions">
        <Select
          id="audit-filter"
          labelText="Event type"
          value={eventType}
          onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setEventType(e.target.value)}
        >
          <SelectItem value="" text="All events" />
          {AUDIT_EVENT_TYPES.map((t) => (
            <SelectItem key={t} value={t} text={label(t)} />
          ))}
        </Select>
        <a href={api.auditCsvUrl(complaintId)} download>
          Export CSV
        </a>
      </div>
      {v ? (
        v.valid ? (
          <Tag
            type="green"
            data-testid="chain-status"
          >{`Hash chain valid (${v.events_checked} events checked)`}</Tag>
        ) : (
          <InlineNotification
            kind="error"
            hideCloseButton
            title="Hash chain broken"
            subtitle={`First broken event: ${v.first_broken_seq ?? 'unknown'}`}
            data-testid="chain-status"
          />
        )
      ) : null}
      {q.isError ? <p role="alert">The audit trail could not be loaded.</p> : null}
      <Table size="sm" aria-label="Audit events">
        <TableHead>
          <TableRow>
            {['Seq', 'Event', 'Actor', 'Time', 'Payload', 'Hash'].map((h) => (
              <TableHeader key={h}>{h}</TableHeader>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {(q.data?.events ?? []).map((e) => (
            <TableRow key={e.event_id}>
              <TableCell>{e.seq}</TableCell>
              <TableCell>{e.event_type}</TableCell>
              <TableCell>{`${e.actor_type} ${e.actor_id}${e.actor_role ? ` (${label(e.actor_role)})` : ''}`}</TableCell>
              <TableCell>{e.occurred_at}</TableCell>
              <TableCell>
                <pre className="cv-pre">{JSON.stringify(e.payload ?? {}, null, 1)}</pre>
              </TableCell>
              <TableCell title={e.hash}>{e.hash.slice(0, 12)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
