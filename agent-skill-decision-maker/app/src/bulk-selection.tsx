import { useLayoutEffect, useRef } from 'react';
import type { Installation, Skill } from './api';

export function locationKey(item: Installation) {
  return item.removalKey ?? item.location;
}

export function batchReview(selection: Map<string, Installation>, skills: Skill[], locale: string): Installation[] {
  // A shared tool directory is moved once. Name all of its owners in the confirmation.
  const owners = new Map<string, Set<string>>();
  for (const skill of skills) {
    for (const item of skill.installations) {
      const key = locationKey(item);
      if (!selection.has(key)) continue;
      let names = owners.get(key);
      if (!names) owners.set(key, names = new Set());
      names.add(item.toolName);
    }
  }
  const list = new Intl.ListFormat(locale);
  return Array.from(selection, ([key, item]) => ({
    ...item, toolName: list.format(owners.get(key) ?? [item.toolName]),
  }));
}

export function BatchCheckbox({ label, checked, mixed, disabled, onChange }: {
  label: string; checked: boolean; mixed: boolean; disabled: boolean; onChange: (checked: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (input.current) input.current.indeterminate = mixed;
  }, [mixed]);
  return <input className="batch-check" ref={input} type="checkbox" aria-label={label} checked={checked}
    disabled={disabled} onChange={(event) => onChange(event.target.checked)}/>;
}
