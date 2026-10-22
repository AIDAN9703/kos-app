import "server-only";

import { notImplemented } from "@/shared/lib/errors";
import type { CustomerOption, CustomerRow } from "./customer.types";

export async function listCustomers(
  _raw: unknown
): Promise<{ rows: CustomerRow[]; total: number }> {
  throw notImplemented("features/customers/customers.data.ts#listCustomers");
}

/** The customer page. Its view model is the W3-1 owner's to define. */
export async function getCustomerPage(_id: string): Promise<unknown> {
  throw notImplemented("features/customers/customers.data.ts#getCustomerPage");
}

export async function updateCustomer(_raw: unknown): Promise<void> {
  throw notImplemented("features/customers/customers.data.ts#updateCustomer");
}

/** The trip composer's customer picker. */
export async function searchCustomersForComposer(_text: string): Promise<CustomerOption[]> {
  throw notImplemented("features/customers/customers.data.ts#searchCustomersForComposer");
}
