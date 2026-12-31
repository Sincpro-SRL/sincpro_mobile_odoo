import { DomainUserError } from "@sincpro/mobile/exceptions";

import type { OdooSession } from "./auth";

export type CredentialIdentity = Pick<
  OdooSession,
  "user" | "server" | "uid" | "db" | "companyId"
>;
export interface SessionCredentials {
  save(identity: CredentialIdentity, password: string): Promise<void>;
  read(identity: CredentialIdentity): Promise<string | null>;
  clear(): Promise<void>;
}

export class LogoutPendingError extends DomainUserError {
  constructor() {
    super("Hay un cierre de sesión pendiente. Reintenta para completarlo.");
  }
}
