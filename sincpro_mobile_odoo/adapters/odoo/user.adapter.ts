import { DomainBackendError } from "@sincpro/mobile/exceptions";
import type { IUserProfileDTO } from "@sincpro/mobile-odoo/domain/auth/auth";
import type { OdooClient } from "@sincpro/mobile-odoo/infrastructure/OdooClient";

interface IResPartner {
  id: number;
  name: string;
  email: string;
  phone: boolean | string;
  mobile: boolean | string;
  street: boolean | string;
  street2: boolean | string;
  city: boolean | string;
  zip: boolean | string;
  country_id: { id: number; display_name: string } | false;
  vat: boolean | string;
  lang: string;
}

interface IResUser {
  id: number;
  name: string;
  login: string;
  tz: string;
  company_id:
    | number
    | [number, string]
    | { id: number; display_name?: string }
    | false;
  company_ids: number[];
  partner_id: IResPartner;
}

const USER_SPEC_QUERY = {
  id: {},
  name: {},
  login: {},
  company_id: {},
  company_ids: {},
  tz: {},
  partner_id: {
    fields: {
      name: {},
      email: {},
      phone: {},
      mobile: {},
      street: {},
      street2: {},
      city: {},
      zip: {},
      state_id: {
        fields: {
          id: {},
          display_name: {},
        },
      },
      country_id: {
        fields: {
          id: {},
          display_name: {},
        },
      },
      vat: {},
      lang: {},
    },
  },
};

function companyReference(value: IResUser["company_id"]): [number, string] {
  if (Array.isArray(value)) return value;
  if (typeof value === "number") return [value, ""];
  if (value && typeof value === "object")
    return [value.id, value.display_name ?? ""];
  throw new DomainBackendError("El usuario no tiene una empresa activa.");
}

class UserAdapterImpl {
  async getProfile(
    uid: number,
    odooClient: Pick<OdooClient, "queryModel">,
  ): Promise<IUserProfileDTO> {
    const result = await odooClient.queryModel<IResUser>(
      "res.users",
      [["id", "=", uid]],
      USER_SPEC_QUERY,
    );

    const user = result.records[0];
    if (result.records.length !== 1 || user?.id !== uid)
      throw new DomainBackendError(
        "El perfil recibido no corresponde al usuario autenticado.",
      );
    const company = companyReference(user.company_id);
    if (
      !Array.isArray(user.company_ids) ||
      !user.company_ids.every((id) => Number.isSafeInteger(id) && id > 0) ||
      !user.company_ids.includes(company[0]) ||
      typeof company[1] !== "string"
    )
      throw new DomainBackendError(
        "La empresa activa no pertenece al usuario.",
      );
    const partner = user.partner_id;

    const parseStringField = (value: boolean | string): string | null =>
      typeof value === "string" ? value : null;

    return {
      id: user.id,
      name: partner?.name || user.name || "",
      email: user.login || "",
      company_id: company,
      company_ids: user.company_ids,
      tz: user.tz || "",
      phone: parseStringField(partner?.phone),
      mobile: parseStringField(partner?.mobile),
      street: parseStringField(partner?.street),
      street2: parseStringField(partner?.street2),
      city: parseStringField(partner?.city),
      zip: parseStringField(partner?.zip),
      countryId: partner?.country_id
        ? [partner.country_id.id, partner.country_id.display_name]
        : null,
      vat: parseStringField(partner?.vat),
      lang: partner?.lang || null,
    };
  }
}

export const UserAdapter = new UserAdapterImpl();
