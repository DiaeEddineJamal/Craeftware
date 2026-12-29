/* Settings given under their names from before Craeftware (FRESCOKIT_*, D218) still count; imported before the rest. */
for (const [name, value] of Object.entries(process.env))
  if (name.startsWith('FRESCOKIT_')) process.env[name.replace('FRESCOKIT_', 'CRAEFTWARE_')] ??= value;
