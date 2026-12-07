import {
  BlockStack,
  Box,
  Button,
  Checkbox,
  DatePicker,
  InlineStack,
  Popover,
  Select,
  Text,
} from "@shopify/polaris";
import type { ReactNode } from "react";
import { useState } from "react";

import type { ReportFilter, ReportKind } from "../reports.server";

const KIND_OPTIONS: Array<{ label: string; value: ReportKind }> = [
  { label: "Slider and bundles", value: "all" },
  { label: "Cart slider", value: "slider" },
  { label: "Bundle discounts", value: "bundle" },
];

type Props = {
  filter: ReportFilter;
  onChange: (filter: ReportFilter) => void;
  // Extra controls shown before the dates (e.g. the store picker).
  children?: ReactNode;
};

type Range = { start: Date; end: Date };

// A filter day ("2026-10-07") as a calendar date of the browser, and back.
// Only the year, month and day are meant; no instant is converted.
export function dayToDate(day: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year, month - 1, date);
}

export function dateToDay(date: Date): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export function formatDay(day: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(dayToDate(day));
}

// Dates are days in each store's own timezone. The period is picked in a
// calendar that names its months (the browser's own date field does not in
// every browser) and applies when "Apply" is pressed.
export function ReportFilters({ filter, onChange, children }: Props) {
  const [open, setOpen] = useState(false);
  const [range, setRange] = useState<Range>({
    start: dayToDate(filter.from),
    end: dayToDate(filter.to),
  });
  const [shown, setShown] = useState({
    month: range.start.getMonth(),
    year: range.start.getFullYear(),
  });

  const toggle = () => {
    if (!open) {
      // Start from what the report shows now, not from an abandoned pick.
      const start = dayToDate(filter.from);
      setRange({ start, end: dayToDate(filter.to) });
      setShown({ month: start.getMonth(), year: start.getFullYear() });
    }
    setOpen(!open);
  };

  const apply = () => {
    onChange({ ...filter, from: dateToDay(range.start), to: dateToDay(range.end) });
    setOpen(false);
  };

  return (
    <InlineStack gap="400" align="start" blockAlign="end" wrap>
      {children}
      <BlockStack gap="100">
        <Text as="span" variant="bodyMd">
          Period
        </Text>
        <Popover
          active={open}
          onClose={() => setOpen(false)}
          preferredAlignment="left"
          fluidContent
          activator={
            <Button onClick={toggle} disclosure>
              {`${formatDay(filter.from)} – ${formatDay(filter.to)}`}
            </Button>
          }
        >
          <Box padding="400">
            <BlockStack gap="400">
              <DatePicker
                month={shown.month}
                year={shown.year}
                selected={range}
                onChange={setRange}
                onMonthChange={(month, year) => setShown({ month, year })}
                disableDatesAfter={new Date()}
                allowRange
                multiMonth
              />
              <InlineStack align="space-between" blockAlign="center">
                <Text as="span" tone="subdued">
                  {`${formatDay(dateToDay(range.start))} – ${formatDay(dateToDay(range.end))}`}
                </Text>
                <InlineStack gap="200">
                  <Button onClick={() => setOpen(false)}>Cancel</Button>
                  <Button variant="primary" onClick={apply}>
                    Apply
                  </Button>
                </InlineStack>
              </InlineStack>
            </BlockStack>
          </Box>
        </Popover>
      </BlockStack>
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
