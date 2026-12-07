import { User } from "../db/models.js";
import { decodeAccessToken } from "./security.js";

export async function getCurrentUser(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);

  if (!match) {
    return res.status(401).json({ detail: "Not authenticated" });
  }

  let payload;
  try {
    payload = decodeAccessToken(match[1]);
  } catch {
    return res.status(401).json({ detail: "Invalid or expired token" });
  }

  const userId = payload?.sub;
  if (!userId) {
    return res.status(401).json({ detail: "Invalid token" });
  }

  const user = await User.findOne({ id: userId });
  if (!user || !user.is_active) {
    return res.status(401).json({ detail: "User not found or inactive" });
  }

  req.user = user;
  return next();
}

export function requireRole(...roles) {
  return async (req, res, next) => {
    await getCurrentUser(req, res, () => {
      if (!roles.includes(req.user.role)) {
        return res.status(403).json({ detail: "Permission denied" });
      }
      return next();
    });
  };
}

