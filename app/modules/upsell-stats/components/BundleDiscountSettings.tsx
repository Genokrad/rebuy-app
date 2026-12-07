import {
  Banner,
  BlockStack,
  Button,
  Card,
  InlineStack,
  Tag,
  Text,
  TextField,
} from "@shopify/polaris";
import { useState } from "react";

import { useSaveSettingsMutation, useSettingsQuery } from "../queries/useSettings";

// The discount names (codes or automatic discount titles) that mark a bundle.
// App-wide: the same list for every store.
export function BundleDiscountSettings() {
  const settings = useSettingsQuery();
  const save = useSaveSettingsMutation();
  const [draft, setDraft] = useState<string[] | null>(null);
  const [newName, setNewName] = useState("");

  const stored = settings.data?.bundleDiscountNames ?? [];
  const canEdit = settings.data?.canEdit ?? false;
  const names = draft ?? stored;
  const isChanged = draft !== null && draft.join("\n") !== stored.join("\n");

  const add = () => {
    const name = newName.trim().toUpperCase();
    if (name && !names.includes(name)) setDraft([...names, name].sort());
    setNewName("");
  };

  return (
    <Card>
      <BlockStack gap="300">
        <Text as="h2" variant="headingMd">
          Bundle discounts
        </Text>
        <Text as="p" tone="subdued">
          A line item counts as a bundle sale when one of these discounts is applied to it
          (a discount code or the title of an automatic discount; letter case does not
          matter). The list is shared by all stores.
        </Text>
        <InlineStack gap="200" wrap>
          {names.map((name) => (
            <Tag
              key={name}
              onRemove={
                canEdit ? () => setDraft(names.filter((item) => item !== name)) : undefined
              }
            >
              {name}
            </Tag>
          ))}
          {settings.isPending && (
            <Text as="span" tone="subdued">
              Loading…
            </Text>
          )}
          {!settings.isPending && names.length === 0 && (
            <Text as="span" tone="subdued">
              No bundle discounts: only cart slider sales are counted.
            </Text>
          )}
        </InlineStack>
        {settings.data && !canEdit && (
          <Text as="p" tone="subdued">
            The list can be changed from the stores that manage the statistics of all stores.
          </Text>
        )}
        {canEdit && (
        <InlineStack gap="200" blockAlign="end">
          <div onKeyDown={(event) => event.key === "Enter" && add()}>
            <TextField
              label="Add a discount name"
              labelHidden
              placeholder="Discount name"
              value={newName}
              onChange={setNewName}
              autoComplete="off"
            />
          </div>
          <Button onClick={add} disabled={!newName.trim() || !settings.data}>
            Add
          </Button>
        </InlineStack>
        )}
        {isChanged && (
          <Banner tone="warning">
            <BlockStack gap="200">
              <Text as="p">
                Saving applies the new list to every store at once, for any period. Only
                orders collected by this app can be counted: lines with a discount are
                stored from the first collection on.
              </Text>
              <InlineStack gap="200">
                <Button
                  variant="primary"
                  loading={save.isPending}
                  onClick={() => save.mutate(names, { onSuccess: () => setDraft(null) })}
                >
                  Save
                </Button>
                <Button onClick={() => setDraft(null)} disabled={save.isPending}>
                  Discard
                </Button>
              </InlineStack>
            </BlockStack>
          </Banner>
        )}
        {(save.error || settings.error) && (
          <Banner tone="critical">
            <p>{(save.error ?? settings.error)?.message}</p>
          </Banner>
        )}
      </BlockStack>
    </Card>
  );
}
