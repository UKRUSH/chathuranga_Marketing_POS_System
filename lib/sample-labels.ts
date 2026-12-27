import { z } from "zod";
export const sampleLabels = {issued:"Issued", returned:"Returned", first:"First package", free:"Released free", used:"Used for a month"};
const day = z.union([z.string().date(),z.literal("")]).optional();
export const sampleFilter = z.object({
  q:z.string().trim().max(100).optional(),id:z.string().uuid().optional(),route:z.union([z.string().uuid(),z.literal("")]).optional(),delivered:z.enum(["","yes","no"]).optional(),
  status:z.enum(["","issued","returned","first","free","used"]).optional(),from:day,to:day,
}).refine(f=>!f.from || !f.to || f.from<=f.to);
