'use client';
// Role selector (T095): development role simulation. The signed token stays in an HttpOnly cookie held by the BFF.
import { Select, SelectItem } from '@carbon/react';
import { AUTHORITIES, type Authority } from '@clearview/shared/enums';
import { label } from '../lib/format';

export interface RoleSelectorProps {
  role: Authority | undefined;
  onChange: (role: Authority) => void;
}

export function RoleSelector({ role, onChange }: RoleSelectorProps) {
  return (
    <Select
      id="role-selector"
      labelText="Signed-in role (development simulation)"
      value={role ?? ''}
      onChange={(e: React.ChangeEvent<HTMLSelectElement>) => onChange(e.target.value as Authority)}
    >
      <SelectItem value="" text="Choose a role" disabled />
      {AUTHORITIES.map((r) => (
        <SelectItem key={r} value={r} text={label(r)} />
      ))}
    </Select>
  );
}
