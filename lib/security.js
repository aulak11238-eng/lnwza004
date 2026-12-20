export function isValidDiscordId(raw) {
  return /^\d{15,22}$/.test(String(raw || '').trim());
}

export function applySecurityHeaders(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
}

export function csvCell(value) {
  let s = String(value ?? '').replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

export function isTrustedCookieMutation(req, isAllowedOriginFn) {
  const origin = req?.headers?.origin;
  if (origin) {
    return Boolean(isAllowedOriginFn(origin));
  }
  const authHeader = String(req?.headers?.authorization || '');
  if (authHeader.startsWith('Bearer ') && authHeader.slice(7).trim().length >= 16) {
    return true;
  }
  return false;
}

export function computeBlueprintDiff(blueprint = {}, resources = {}) {
  const liveRoles = Array.isArray(resources?.roles) ? resources.roles : [];
  const liveCats = Array.isArray(resources?.categories) ? resources.categories : [];
  const liveText = Array.isArray(resources?.textChannels) ? resources.textChannels : [];
  const liveVoice = Array.isArray(resources?.voiceChannels) ? resources.voiceChannels : [];

  const roleNames = new Set(liveRoles.map(r => String(r?.name || '').trim().toLowerCase()));
  const catNames = new Set(liveCats.map(c => String(c?.name || '').trim().toLowerCase()));
  const chNames = new Set(
    [...liveText, ...liveVoice].map(c => String(c?.name || '').trim().toLowerCase())
  );

  const toCreateRoles = [];
  const toSkipRoles = [];
  for (const r of Array.isArray(blueprint?.roles) ? blueprint.roles : []) {
    const name = String(r?.name || '').trim();
    if (!name) continue;
    if (roleNames.has(name.toLowerCase())) toSkipRoles.push(name);
    else toCreateRoles.push({ name, color: r.color || '#e12d84', perm: r.perm || 'member' });
  }

  const toCreateCats = [];
  const toSkipCats = [];
  const toCreateChannels = [];
  const toSkipChannels = [];

  for (const cat of Array.isArray(blueprint?.cats) ? blueprint.cats : []) {
    const catName = String(cat?.name || '').trim();
    if (!catName) continue;
    if (catNames.has(catName.toLowerCase())) toSkipCats.push(catName);
    else toCreateCats.push(catName);

    for (const ch of Array.isArray(cat?.chs) ? cat.chs : []) {
      const chName = String(ch?.name || '').trim();
      if (!chName) continue;
      if (chNames.has(chName.toLowerCase())) {
        toSkipChannels.push(chName);
      } else {
        toCreateChannels.push({
          name: chName,
          category: catName,
          type: ch.type === 'voice' ? 'voice' : 'text',
          access: ch.access || 'public'
        });
      }
    }
  }

  return {
    toCreateRoles,
    toSkipRoles,
    toCreateCats,
    toSkipCats,
    toCreateChannels,
    toSkipChannels,
    summary: {
      createRolesCount: toCreateRoles.length,
      skipRolesCount: toSkipRoles.length,
      createCatsCount: toCreateCats.length,
      skipCatsCount: toSkipCats.length,
      createChannelsCount: toCreateChannels.length,
      skipChannelsCount: toSkipChannels.length
    }
  };
}
