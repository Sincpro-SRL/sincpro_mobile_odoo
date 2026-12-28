import type { SessionCredentials } from "@sincpro/mobile-odoo/domain/auth/credentials";
import * as SecureStore from "expo-secure-store";

const key = "sincpro.odoo.session.v1";

export const sessionCredentials: SessionCredentials = {
  async save({ server, db, uid, user }, password) {
    await SecureStore.setItemAsync(
      key,
      JSON.stringify({ server, db, uid, user, password }),
      {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      },
    );
  },
  async read({ server, db, uid, user }) {
    const raw = await SecureStore.getItemAsync(key);
    if (!raw) return null;
    const stored: unknown = JSON.parse(raw);
    if (
      !stored ||
      typeof stored !== "object" ||
      !("server" in stored) ||
      stored.server !== server ||
      !("db" in stored) ||
      stored.db !== db ||
      !("uid" in stored) ||
      stored.uid !== uid ||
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
