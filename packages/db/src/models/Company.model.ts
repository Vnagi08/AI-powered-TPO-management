import { Schema, model } from "mongoose";

const companySchema = new Schema(
  {
    name: { type: String, required: true, unique: true },
    website: { type: String },
    industry: { type: String },
    verifiedByAdmin: { type: Boolean, default: false },
    // Set only on demo data — see apps/server/src/utils/demo.ts.
    isDemo: { type: Boolean },
  },
  { timestamps: true },
);

export const Company = model("Company", companySchema);
