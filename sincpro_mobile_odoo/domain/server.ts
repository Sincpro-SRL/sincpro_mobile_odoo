import { DomainValidationError } from "@sincpro/mobile/exceptions";

export interface IServer {
  id?: number;
  server: string;
  database: string;
}

export function normalizeServer(input: IServer): IServer {
  const database = input.database.trim();
  const value = input.server.trim();
  if (!database || !value)
    throw new DomainValidationError("Indica el servidor y la base de datos.");
  let url: URL;
  try {
    url = new URL(value.includes("://") ? value : "https://" + value);
  } catch {
    throw new DomainValidationError("La dirección del servidor es inválida.");
  }
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new DomainValidationError(
      "La dirección debe usar HTTP o HTTPS sin credenciales ni parámetros.",
    );
  return { server: url.href.replace(/\/+$/, ""), database };
}

/** Older versions accepted invalid settings. Let the host offer configuration again. */
export function configuredServer(saved: IServer | null): IServer | null {
  if (!saved) return null;
  try {
    return normalizeServer(saved);
  } catch (error) {
    if (error instanceof DomainValidationError) return null;
    throw error;
  }
}
