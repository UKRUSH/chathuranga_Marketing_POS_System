/** Shared by the (client) customer form and the (server) pages that render it. */

export type CustomerFormValues = {
  name: string;
  businessName: string;
  phone: string;
  phone2: string;
  address: string;
  areaId: string;
  type: string;
  creditLimit: string;
  notes: string;
};

export const EMPTY_CUSTOMER: CustomerFormValues = {
  name: "",
  businessName: "",
  phone: "",
  phone2: "",
  address: "",
  areaId: "",
  type: "retail",
  creditLimit: "0",
  notes: "",
};
