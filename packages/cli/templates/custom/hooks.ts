/*
 * The client's hooks around saves (see core/HOOKS.md). A `before…` hook may change the data or
 * refuse with a HookError (its message in each of the site's languages); an `after…` hook runs
 * once the data is stored and never undoes it.
 */
import { defineHooks } from '@craeftware/api';

export default defineHooks({
  // 'submission.afterSave': async ({ type, data, ref }) => {
  //   if (type === 'contact') await tellTheTeam(data, ref);
  // },
});
