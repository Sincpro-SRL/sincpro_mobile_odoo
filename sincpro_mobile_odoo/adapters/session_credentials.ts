import type { SessionCredentials } from "@sincpro/mobile-odoo/domain/auth/credentials";
import * as SecureStore from "expo-secure-store";

const key = "sincpro.odoo.session.v1";

export const sessionCredentials: SessionCredentials = {
  async save({ server, db, uid, companyId, user }, password) {
    await SecureStore.setItemAsync(
      key,
      JSON.stringify({ server, db, uid, companyId, user, password }),
      {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      },
    );
  },
  async read({ server, db, uid, companyId, user }) {
    const raw = await SecureStore.getItemAsync(key);
    if (!raw) return null;
    let stored: unknown;
    try {
      stored = JSON.parse(raw);
    } catch {
      // A JSON parser error may include part of the stored secret.
      return null;
    }
    if (
      !stored ||
      typeof stored !== "object" ||
      !("server" in stored) ||
      stored.server !== server ||
      !("db" in stored) ||
      stored.db !== db ||
      !("uid" in stored) ||
      stored.uid !== uid ||
      !("companyId" in stored) ||
      stored.companyId !== companyId ||
      !("user" in stored) ||
      stored.user !== user ||
      !("password" in stored) ||
      typeof stored.password !== "string"
    )
      return null;
    return stored.password;
  },
  async clear() {
    await SecureStore.deleteItemAsync(key);
  },
};
