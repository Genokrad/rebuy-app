import { Checkbox, InlineStack, Select, TextField } from "@shopify/polaris";
import type { ReactNode } from "react";

import type { ReportFilter, ReportKind } from "../reports.server";

const KIND_OPTIONS: Array<{ label: string; value: ReportKind }> = [
  { label: "Slider and bundles", value: "all" },
  { label: "Cart slider", value: "slider" },
  { label: "Bundle discounts", value: "bundle" },
];

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

type Props = {
  filter: ReportFilter;
  onChange: (filter: ReportFilter) => void;
  // Extra controls shown before the dates (e.g. the store picker).
  children?: ReactNode;
};

// Dates are days in each store's own timezone. A change applies at once; a
// half-typed or reversed range is ignored until it is valid.
export function ReportFilters({ filter, onChange, children }: Props) {
  const setDay = (key: "from" | "to") => (value: string) => {
    if (!DAY_PATTERN.test(value)) return;
    const next = { ...filter, [key]: value };
    if (next.from <= next.to) onChange(next);
  };

  return (
    <InlineStack gap="400" align="start" blockAlign="end" wrap>
      {children}
      <TextField
        label="From"
        type="date"
        value={filter.from}
        max={filter.to}
        onChange={setDay("from")}
        autoComplete="off"
      />
      <TextField
        label="To"
        type="date"
        value={filter.to}
        min={filter.from}
        onChange={setDay("to")}
        autoComplete="off"
      />
      <Select
        label="Count"
        options={KIND_OPTIONS}
        value={filter.kind}
        onChange={(value) => onChange({ ...filter, kind: value as ReportKind })}
      />
      <Checkbox
        label="Include cancelled orders"
        checked={filter.includeCancelled}
        onChange={(checked) => onChange({ ...filter, includeCancelled: checked })}
      />
    </InlineStack>
  );
}
