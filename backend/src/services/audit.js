import { AuditLog } from "../db/models.js";

export async function recordAudit({
  actorUserId = null,
  action,
  entityType,
  entityId,
  oldValue = null,
  newValue = null,
  evidence = null,
  session = null,
}) {
  const doc = new AuditLog({
    actor_user_id: actorUserId,
    action,
    entity_type: entityType,
    entity_id: String(entityId),
    old_value: oldValue,
    new_value: newValue,
    evidence,
  });

  if (session) {
    await doc.save({ session });
  } else {
    await doc.save();
  }
  return doc;
}

