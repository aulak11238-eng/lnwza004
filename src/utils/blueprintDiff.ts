import type { Blueprint } from '../types';

export interface ExistingGuildSnapshot {
  categories: { id: string; name: string }[];
  textChannels: { id: string; name: string }[];
  roles: { id: string; name: string }[];
}

export interface BlueprintDiffResult {
  newCategories: string[];
  existingCategories: string[];
  newChannels: string[];
  existingChannels: string[];
  newRoles: string[];
  existingRoles: string[];
}

function normName(s: string): string {
  return String(s || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-');
}

function normCatOrRole(s: string): string {
  return String(s || '').trim().toLowerCase();
}

export function computeBlueprintDiff(bp: Blueprint, existing: ExistingGuildSnapshot): BlueprintDiffResult {
  const catSet = new Set((existing.categories || []).map(c => normCatOrRole(c.name)));
  const chSet = new Set((existing.textChannels || []).map(c => normName(c.name)));
  const roleSet = new Set((existing.roles || []).map(r => normCatOrRole(r.name)));

  const newCategories: string[] = [];
  const existingCategories: string[] = [];
  const newChannels: string[] = [];
  const existingChannels: string[] = [];
  const newRoles: string[] = [];
  const existingRoles: string[] = [];

  for (const c of bp.cats || []) {
    if (catSet.has(normCatOrRole(c.name))) {
      existingCategories.push(c.name);
    } else {
      newCategories.push(c.name);
    }
    for (const ch of c.chs || []) {
      if (chSet.has(normName(ch.name))) {
        existingChannels.push(ch.name);
      } else {
        newChannels.push(ch.name);
      }
    }
  }

  for (const r of bp.roles || []) {
    if (roleSet.has(normCatOrRole(r.name))) {
      existingRoles.push(r.name);
    } else {
      newRoles.push(r.name);
    }
  }

  return {
    newCategories,
    existingCategories,
    newChannels,
    existingChannels,
    newRoles,
    existingRoles
  };
}
