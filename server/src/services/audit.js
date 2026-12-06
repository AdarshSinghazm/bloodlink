import { AuditLog } from '../models/index.js';

/** Fire-and-forget: an audit write must never break the action it describes. */
export function audit(request, action, actor = 'system', detail = undefined) {
  AuditLog.create({ request, action, actor, detail }).catch((err) => console.error('[audit]', err.message));
}
