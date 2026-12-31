import { describe, expect, it } from "vitest";
import {
  EXPENSE_PARAM_NAMES,
  PARAM_LABELS,
  STORE_PARAM_NAMES,
  emptyPolicy,
  formatCents,
  getParamValue,
  policyWith,
  validateParamValue,
  validatePolicy,
} from "@/engine/params";

describe("params", () => {
  it("lists every parameter of each kind with a label", () => {
    expect(STORE_PARAM_NAMES).toHaveLength(19);
    expect(EXPENSE_PARAM_NAMES).toHaveLength(10);
    for (const name of [...STORE_PARAM_NAMES, ...EXPENSE_PARAM_NAMES]) expect(PARAM_LABELS[name].length).toBeGreaterThan(0);
  });

  it("builds an empty policy where everything is silent", () => {
    const policy = emptyPolicy("store");
    expect(validatePolicy(policy)).toEqual([]);
    expect(STORE_PARAM_NAMES.every((name) => getParamValue(policy, name) === null)).toBe(true);
    expect(Object.keys(emptyPolicy("expense").params).sort()).toEqual([...EXPENSE_PARAM_NAMES].sort());
  });

  it("validates values by type and range", () => {
    expect(validateParamValue("store", "returnWindowDays", 30)).toBeNull();
    expect(validateParamValue("store", "returnWindowDays", null)).toBeNull();
    expect(validateParamValue("store", "returnWindowDays", -1)).not.toBeNull();
    expect(validateParamValue("store", "returnWindowDays", 1.5)).not.toBeNull();
    expect(validateParamValue("store", "couponPct", 101)).not.toBeNull();
    expect(validateParamValue("store", "refundMethod", "store_credit")).toBeNull();
    expect(validateParamValue("store", "refundMethod", "cash")).not.toBeNull();
    expect(validateParamValue("store", "couponsStackable", "yes")).not.toBeNull();
    expect(validateParamValue("store", "perDiem", 100)).not.toBeNull();
    expect(validateParamValue("expense", "toString", 1)).not.toBeNull();
  });

  it("reports invalid policies instead of throwing", () => {
    expect(validatePolicy(null)).not.toEqual([]);
    expect(validatePolicy({ kind: "shop", params: {} })).not.toEqual([]);
    expect(validatePolicy(policyWith("store", { restockingFeePct: 500 }))).toHaveLength(1);
  });

  it("formats cents", () => {
    expect(formatCents(123456)).toBe("$1234.56");
    expect(formatCents(-5)).toBe("-$0.05");
  });
});
