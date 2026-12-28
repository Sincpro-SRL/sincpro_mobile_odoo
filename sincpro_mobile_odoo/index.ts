export {
  type CredentialIdentity,
  OdooSession,
  type SessionCredentials,
} from "./domain/auth";
export { EOdooRepository } from "./domain/repository";
export { type IServer, normalizeServer } from "./domain/server";
export * from "./entrypoints/ui";
export type { OdooDependencies } from "./infrastructure/dependencies";
export {
  getOdooClient,
  OdooClient,
  OdooCredentialsRejected,
  OdooHttpError,
  OdooRpcError,
} from "./infrastructure/OdooClient";
export { OdooModule, odooModule } from "./odoo_module";
export * from "./operations";
export * from "./services";
export * from "./ui/screens";
