'use client';
// Complaint table (T096): Carbon DataTable with server-side pagination, sorting and the contract filters.
// The table never receives marker codes; only a vulnerable flag and FCA drivers.
import Link from 'next/link';
import {
  DataTable,
  Pagination,
  Select,
  SelectItem,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  Tag,
  TextInput,
} from '@carbon/react';
import { CASE_STATUSES, CHANNELS, FCA_DRIVERS, PRIORITIES, SENTIMENTS } from '@clearview/shared/enums';
import type { ComplaintSummary, ListQuery } from '../lib/api-client';
import { duration, gbp, label, percent } from '../lib/format';

export const SORTABLE = {
  received_at: 'Received',
  priority: 'Priority',
  sla_due_at: 'SLA remaining',
  total_redress: 'Redress',
  composite_confidence: 'Confidence',
} as const;
type SortKey = keyof typeof SORTABLE;

export interface ComplaintTableProps {
  items: readonly ComplaintSummary[];
  total: number;
  query: ListQuery;
  onQuery: (q: ListQuery) => void;
}

interface FilterDef {
  key: 'status' | 'priority' | 'channel' | 'sentiment_label' | 'fca_driver';
  title: string;
  options: readonly string[];
}

const FILTERS: readonly FilterDef[] = [
  { key: 'status', title: 'Status', options: CASE_STATUSES },
  { key: 'priority', title: 'Priority', options: PRIORITIES },
  { key: 'channel', title: 'Channel', options: CHANNELS },
  { key: 'sentiment_label', title: 'Sentiment', options: SENTIMENTS },
  { key: 'fca_driver', title: 'FCA driver', options: FCA_DRIVERS },
];

const HEADERS: ReadonlyArray<{ key: string; header: string; sort?: SortKey }> = [
  { key: 'complaint_id', header: 'Case' },
  { key: 'customer_id', header: 'Customer' },
  { key: 'received_at', header: 'Received', sort: 'received_at' },
  { key: 'channel', header: 'Channel' },
  { key: 'issue_category', header: 'Issue' },
  { key: 'priority', header: 'Priority', sort: 'priority' },
  { key: 'status', header: 'Status' },
  { key: 'sentiment_label', header: 'Sentiment' },
  { key: 'flags', header: 'Flags' },
  { key: 'total_redress', header: 'Redress', sort: 'total_redress' },
  { key: 'route', header: 'Route' },
  { key: 'required_authority', header: 'Authority' },
  { key: 'sla_remaining_seconds', header: 'SLA remaining', sort: 'sla_due_at' },
  { key: 'composite_confidence', header: 'Confidence', sort: 'composite_confidence' },
];

const cell = (c: ComplaintSummary, key: string): React.ReactNode => {
  switch (key) {
    case 'complaint_id':
      return <Link href={`/complaints/${encodeURIComponent(c.complaint_id)}`}>{c.complaint_id}</Link>;
    case 'customer_id':
      return c.customer_id;
    case 'received_at':
      return c.received_at.slice(0, 16).replace('T', ' ');
    case 'channel':
      return label(c.channel);
    case 'issue_category':
      return label(c.issue_category);
    case 'status':
      return label(c.status);
    case 'sentiment_label':
      return label(c.sentiment_label);
    case 'required_authority':
      return label(c.required_authority);
    case 'priority':
      return c.priority ? (
        <Tag type={c.priority === 'P1' ? 'red' : c.priority === 'P2' ? 'blue' : 'gray'}>{c.priority}</Tag>
      ) : (
        '—'
      );
    case 'flags': {
      const drivers = c.fca_drivers?.map(label).join(', ') ?? '';
      return (
        <span className="cv-tag-row">
          {c.vulnerable ? <Tag type="magenta">{`Vulnerable${drivers ? `: ${drivers}` : ''}`}</Tag> : null}
          {c.legal_threat ? <Tag type="red">Legal threat</Tag> : null}
          {c.deadline_alert ? <Tag type="red">Deadline</Tag> : null}
        </span>
      );
    }
    case 'total_redress':
      return gbp(c.total_redress);
    case 'route':
      return c.route ?? '—';
    case 'sla_remaining_seconds':
      return duration(c.sla_remaining_seconds);
    case 'composite_confidence':
      return percent(c.composite_confidence);
    default:
      return '—';
  }
};

export function ComplaintTable({ items, total, query, onQuery }: ComplaintTableProps) {
  const set = (patch: Partial<ListQuery>) => onQuery({ ...query, page: 1, ...patch });
  const rows = items.map((c) => ({
    id: c.complaint_id,
    ...Object.fromEntries(HEADERS.map((h) => [h.key, cell(c, h.key)])),
  }));
  const sort = query.sort as SortKey | undefined;

  return (
    <section aria-label="Complaints" className="cv-section">
      <div className="cv-filters">
        <TextInput
          id="filter-q"
          labelText="Case or customer id starts with"
          value={query.q ?? ''}
          maxLength={32}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => set({ q: e.target.value })}
        />
        {FILTERS.map((f) => (
          <Select
            key={f.key}
            id={`filter-${f.key}`}
            labelText={f.title}
            value={query[f.key] ?? ''}
            onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
              set({ [f.key]: e.target.value || undefined })
            }
          >
            <SelectItem value="" text="Any" />
            {f.options.map((o) => (
              <SelectItem key={o} value={o} text={label(o)} />
            ))}
          </Select>
        ))}
        <Select
          id="filter-vulnerable"
          labelText="Vulnerable"
          value={query.vulnerable === undefined ? '' : String(query.vulnerable)}
          onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
            set({ vulnerable: e.target.value === '' ? undefined : e.target.value === 'true' })
          }
        >
          <SelectItem value="" text="Any" />
          <SelectItem value="true" text="Yes" />
          <SelectItem value="false" text="No" />
        </Select>
      </div>

      <DataTable rows={rows} headers={HEADERS.map((h) => ({ key: h.key, header: h.header }))}>
        {({ rows: r, headers, getTableProps, getHeaderProps, getRowProps }) => (
          <TableContainer>
            <Table {...getTableProps()} aria-label="Complaint list">
              <TableHead>
                <TableRow>
                  {headers.map((h) => {
                    const def = HEADERS.find((x) => x.key === h.key)!;
                    const { key: _k, ...props } = getHeaderProps({ header: h });
                    return def.sort ? (
                      <TableHeader
                        key={h.key}
                        {...props}
                        isSortable
                        isSortHeader={sort === def.sort}
                        sortDirection={sort === def.sort ? (query.order === 'asc' ? 'ASC' : 'DESC') : 'NONE'}
                        onClick={() =>
                          set({
                            sort: def.sort,
                            order: sort === def.sort && query.order !== 'asc' ? 'asc' : 'desc',
                          })
                        }
                      >
                        {h.header}
                      </TableHeader>
                    ) : (
                      <TableHeader key={h.key} {...props} isSortable={false}>
                        {h.header}
                      </TableHeader>
                    );
                  })}
                </TableRow>
              </TableHead>
              <TableBody>
                {r.map((row) => {
                  const { key: _k, ...rp } = getRowProps({ row });
                  return (
                    <TableRow key={row.id} {...rp} data-testid={`row-${row.id}`}>
                      {row.cells.map((c) => (
                        <TableCell key={c.id}>{c.value as React.ReactNode}</TableCell>
                      ))}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </DataTable>
      <Pagination
        page={query.page ?? 1}
        pageSize={query.page_size ?? 25}
        pageSizes={[10, 25, 50, 100]}
        totalItems={total}
        onChange={({ page, pageSize }: { page: number; pageSize: number }) =>
          onQuery({ ...query, page, page_size: pageSize })
        }
      />
    </section>
  );
}
