import type { OdooSession } from "./auth";

export type CredentialIdentity = Pick<
  OdooSession,
  "user" | "server" | "uid" | "db"
>;
export interface SessionCredentials {
  save(identity: CredentialIdentity, password: string): Promise<void>;
  read(identity: CredentialIdentity): Promise<string | null>;
  clear(): Promise<void>;
}
