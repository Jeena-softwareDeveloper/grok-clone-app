import { Trans, useLingui } from "@lingui/react/macro";
import type {
  AdminCredentialSummary,
  AdminEnvCredentialStatus,
  CredentialCategory,
} from "@rakazo/contracts";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Field,
  FieldLabel,
  FormActions,
  Input,
  ListSearchInput,
  OptionSelect,
  SectionHeading,
  Spinner,
  Switch,
  ToggleGroup,
  ToggleGroupItem,
  toast,
} from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Plus, Star, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { Notice } from "../../components/Notice";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { errorText } from "../../lib/query/user-error";
import { AdminLayout } from "./AdminShellPage";
import { formatShortDate } from "./format";

interface CredDraft {
  id?: string;
  category: CredentialCategory;
  provider: string;
  label: string;
  secretValue: string;
  secondarySecret: string;
  webhookSecret: string;
  allowedModels: string[];
  customModelsText: string;
  defaultModelId: string;
  priority: string;
  enabled: boolean;
  isDefault: boolean;
}

type ProviderFilter = "all" | CredentialCategory;

const CATEGORIES: readonly CredentialCategory[] = [
  "ai_model",
  "billing",
  "sandbox",
  "email",
  "media",
  "voice",
  "search",
];

const PROVIDER_FILTERS: readonly ProviderFilter[] = [
  "ai_model",
  ...CATEGORIES.filter((c) => c !== "ai_model"),
  "all",
];

function emptyCredDraft(provider?: AdminEnvCredentialStatus): CredDraft {
  return {
    category: provider?.category ?? "ai_model",
    provider: provider?.provider ?? "",
    label: provider ? `${provider.label} Pool` : "",
    secretValue: "",
    secondarySecret: "",
    webhookSecret: "",
    allowedModels: [],
    customModelsText: "",
    defaultModelId: provider?.availableModels?.[0]?.id ?? "",
    priority: "100",
    enabled: true,
    isDefault: false,
  };
}

function draftFromSaved(
  item: AdminCredentialSummary,
  providerInfo?: AdminEnvCredentialStatus,
  activeDefaultModelId?: string | null,
): CredDraft {
  const catalogIds = new Set((providerInfo?.availableModels ?? []).map((m) => m.id));
  const selectedCatalog = item.allowedModels.filter((id) => catalogIds.has(id));
  const customOnly = item.allowedModels.filter((id) => !catalogIds.has(id));
  const fallbackModel =
    (item.isDefault && activeDefaultModelId ? activeDefaultModelId : null) ??
    item.allowedModels[0] ??
    providerInfo?.availableModels?.[0]?.id ??
    "";
  return {
    id: item.id,
    category: item.category,
    provider: item.provider,
    label: item.label,
    secretValue: "",
    secondarySecret: "",
    webhookSecret: "",
    allowedModels: selectedCatalog,
    customModelsText: customOnly.join(", "),
    defaultModelId: fallbackModel,
    priority: String(item.priority),
    enabled: item.enabled,
    isDefault: item.isDefault,
  };
}

function parseCustomModels(text: string): string[] {
  return text
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
}

export function AdminCredentialsPage() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();

  const [draft, setDraft] = useState<CredDraft | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [providerFilter, setProviderFilter] = useState<ProviderFilter>("ai_model");
  const [providerSearch, setProviderSearch] = useState("");
  const [defaultProvider, setDefaultProvider] = useState("");
  const [defaultModelId, setDefaultModelId] = useState("");

  const { data, isLoading, error } = useQuery(queries.admin.credentials.list.queryOptions());

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: queries.admin.credentials.list.queryKey() });
    await queryClient.invalidateQueries({ queryKey: queries.admin.config.get.queryKey() });
    await queryClient.invalidateQueries({ queryKey: queries.admin.dashboard.summary.queryKey() });
  };

  useEffect(() => {
    if (!data) return;
    const aiProviders = data.providers.filter((p) => p.category === "ai_model");
    const defaultSavedAi = data.saved.find(
      (s) => s.category === "ai_model" && s.isDefault && s.enabled,
    );
    const activeConfigured =
      aiProviders.find((p) => p.provider === data.defaultModelProvider) ??
      aiProviders.find((p) => p.provider === defaultSavedAi?.provider) ??
      aiProviders.find((p) => p.vaultConfigured || p.envConfigured) ??
      aiProviders[0];
    const nextProvider = data.defaultModelProvider ?? activeConfigured?.provider ?? "";
    const providerCatalog =
      aiProviders.find((p) => p.provider === nextProvider)?.availableModels ?? [];
    const nextModel =
      data.defaultModelId ?? defaultSavedAi?.allowedModels[0] ?? providerCatalog[0]?.id ?? "";
    setDefaultProvider(nextProvider);
    setDefaultModelId(nextModel);
  }, [data]);

  const upsertSave = useSave<CredDraft>({
    save: async (item, rpc) => {
      const mergedAllowed = [
        ...new Set([...item.allowedModels, ...parseCustomModels(item.customModelsText)]),
      ];
      await rpc.admin.credentials.upsert({
        ...(item.id ? { id: item.id } : {}),
        category: item.category,
        provider: item.provider.trim().toLowerCase(),
        label: item.label.trim(),
        ...(item.secretValue.trim() ? { secretValue: item.secretValue.trim() } : {}),
        ...(item.secondarySecret.trim() ? { secondarySecret: item.secondarySecret.trim() } : {}),
        ...(item.webhookSecret.trim() ? { webhookSecret: item.webhookSecret.trim() } : {}),
        enabled: item.enabled,
        isDefault: item.isDefault,
        allowedModels: mergedAllowed,
        ...(item.category === "ai_model" && item.isDefault && item.defaultModelId.trim()
          ? { defaultModelId: item.defaultModelId.trim() }
          : {}),
        priority: Math.max(0, Math.round(Number(item.priority) || 0)),
      });
    },
    failed: t`Could not save credential.`,
    onSaved: async () => {
      setDraft(null);
      toast.success(t`Credential saved`);
      await refresh();
    },
  });

  const makeDefaultSave = useSave<AdminCredentialSummary>({
    save: async (item, rpc) => {
      const providerInfo = data?.providers.find(
        (p) => p.category === item.category && p.provider === item.provider,
      );
      const nextDefaultModel =
        item.allowedModels[0] ?? providerInfo?.availableModels?.[0]?.id ?? undefined;
      await rpc.admin.credentials.upsert({
        id: item.id,
        category: item.category,
        provider: item.provider,
        label: item.label,
        enabled: true,
        isDefault: true,
        allowedModels: item.allowedModels,
        ...(nextDefaultModel ? { defaultModelId: nextDefaultModel } : {}),
        priority: item.priority,
      });
    },
    failed: t`Could not set default key.`,
    onSaved: async () => {
      toast.success(t`Default LLM updated for customers`);
      await refresh();
    },
  });

  const saveCustomerDefault = useSave<{ provider: string; modelId: string }>({
    save: async (choice, rpc) => {
      await rpc.admin.config.update({
        defaultModelProvider: choice.provider || null,
        defaultModelId: choice.modelId || null,
      });
    },
    failed: t`Could not update customer default model.`,
    onSaved: async () => {
      toast.success(t`Customer default model updated`);
      await refresh();
    },
  });

  const testSave = useSave<string, { ok: boolean; message: string | null }>({
    save: async (id, rpc) => rpc.admin.credentials.test({ id }),
    failed: t`Credential test failed.`,
    onSaved: async (res) => {
      if (res.ok) toast.success(t`Connection verified`);
      else toast.error(res.message ?? t`Verification failed`);
      await refresh();
    },
  });

  const deleteSave = useSave<string>({
    save: async (id, rpc) => {
      await rpc.admin.credentials.delete({ id });
    },
    failed: t`Could not delete credential.`,
    onSaved: async () => {
      setDeletingId(null);
      toast.success(t`Credential removed`);
      await refresh();
    },
  });

  const categoryLabels: Record<CredentialCategory, string> = {
    ai_model: t`LLM & AI Models`,
    billing: t`Billing`,
    sandbox: t`Sandbox`,
    email: t`Email`,
    media: t`Media`,
    voice: t`Voice`,
    search: t`Search`,
  };

  const providers = data?.providers ?? [];
  const normalizedSearch = providerSearch.trim().toLowerCase();
  const visibleProviders = providers.filter((provider) => {
    if (providerFilter !== "all" && provider.category !== providerFilter) return false;
    if (!normalizedSearch) return true;
    return (
      provider.label.toLowerCase().includes(normalizedSearch) ||
      provider.provider.toLowerCase().includes(normalizedSearch) ||
      categoryLabels[provider.category].toLowerCase().includes(normalizedSearch)
    );
  });

  const activeCategoryTabs = PROVIDER_FILTERS.filter((filterKey) => {
    if (filterKey === "all" || filterKey === "ai_model") return true;
    return providers.some((p) => p.category === filterKey);
  });

  const providersForDraftCategory = providers.filter((p) => p.category === draft?.category);
  const draftProviderInfo = providers.find(
    (p) => p.category === draft?.category && p.provider === draft?.provider,
  );
  const aiProviders = providers.filter((p) => p.category === "ai_model");
  const configuredAiProviders = aiProviders.filter((p) => p.vaultConfigured || p.envConfigured);
  const selectableDefaultProviders =
    configuredAiProviders.length > 0 ? configuredAiProviders : aiProviders;
  const modelsForSelectedDefaultProvider =
    aiProviders.find((p) => p.provider === defaultProvider)?.availableModels ?? [];
  const savedAllowedForSelectedDefault = [
    ...new Set(
      (data?.saved ?? [])
        .filter((s) => s.category === "ai_model" && s.provider === defaultProvider && s.enabled)
        .flatMap((s) => s.allowedModels),
    ),
  ];
  const defaultModelOptions =
    savedAllowedForSelectedDefault.length > 0
      ? savedAllowedForSelectedDefault.map((id) => ({
          value: id,
          label: modelsForSelectedDefaultProvider.find((m) => m.id === id)?.label ?? id,
        }))
      : modelsForSelectedDefaultProvider.map((m) => ({ value: m.id, label: m.label }));

  const openDraftForProvider = (provider: AdminEnvCredentialStatus) => {
    const existing = data?.saved.find(
      (item) => item.category === provider.category && item.provider === provider.provider,
    );
    setDraft(
      existing
        ? draftFromSaved(existing, provider, data?.defaultModelId)
        : emptyCredDraft(provider),
    );
  };

  return (
    <AdminLayout
      title={<Trans>Credentials vault</Trans>}
      actions={
        <Button
          size="sm"
          className="rounded-lg bg-orange-600 text-white hover:bg-orange-700"
          onClick={() => setDraft(emptyCredDraft(visibleProviders[0] ?? providers[0]))}
        >
          <Plus className="size-4" aria-hidden />
          <Trans>Add key</Trans>
        </Button>
      }
    >
      {isLoading ? (
        <div className="flex justify-center py-12">
          <Spinner />
        </div>
      ) : error ? (
        <Notice tone="error">{errorText(error, t`Could not load credentials.`)}</Notice>
      ) : !data ? null : (
        <div className="space-y-8">
          <Card size="sm" className="rounded-lg border-slate-200 bg-white text-slate-900 shadow-xs">
            <CardHeader className="rounded-t-lg pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-body font-semibold">
                  <Trans>Active customer default LLM</Trans>
                </CardTitle>
                <Badge className="border border-emerald-200 bg-emerald-50 text-emerald-700">
                  <Trans>Locked for customers</Trans>
                </Badge>
              </div>
              <p className="text-body-xs text-slate-500">
                <Trans>
                  All customer chats run automatically on this model with no model selection shown
                  inside the app.
                </Trans>
              </p>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <Field>
                <FieldLabel htmlFor="active-default-provider">
                  <Trans>Default provider</Trans>
                </FieldLabel>
                <OptionSelect
                  id="active-default-provider"
                  size="sm"
                  value={defaultProvider}
                  onValueChange={(nextProvider) => {
                    setDefaultProvider(nextProvider);
                    const nextModels =
                      aiProviders.find((p) => p.provider === nextProvider)?.availableModels ?? [];
                    setDefaultModelId(nextModels[0]?.id ?? "");
                  }}
                  options={selectableDefaultProviders.map((p) => ({
                    value: p.provider,
                    label: p.vaultConfigured || p.envConfigured ? p.label : `${p.label} (no key)`,
                  }))}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="active-default-model">
                  <Trans>Default model</Trans>
                </FieldLabel>
                {defaultModelOptions.length > 0 ? (
                  <OptionSelect
                    id="active-default-model"
                    size="sm"
                    value={defaultModelId}
                    onValueChange={setDefaultModelId}
                    options={defaultModelOptions}
                  />
                ) : (
                  <Input
                    id="active-default-model"
                    size="sm"
                    value={defaultModelId}
                    onChange={(e) => setDefaultModelId(e.target.value)}
                    placeholder={t`Model ID`}
                  />
                )}
              </Field>
              <Button
                type="button"
                size="sm"
                className="rounded-lg bg-orange-600 text-white hover:bg-orange-700"
                disabled={saveCustomerDefault.pending || !defaultProvider || !defaultModelId}
                onClick={() =>
                  saveCustomerDefault.run({ provider: defaultProvider, modelId: defaultModelId })
                }
              >
                <Check className="size-3.5" aria-hidden />
                <Trans>Save default</Trans>
              </Button>
            </CardContent>
          </Card>

          <section className="space-y-3">
            <SectionHeading>
              <Trans>Saved pooled keys</Trans>
            </SectionHeading>
            {data.saved.length === 0 ? (
              <Empty className="rounded-lg border border-slate-200 bg-white py-10">
                <EmptyHeader>
                  <EmptyTitle>
                    <Trans>No encrypted vault keys yet</Trans>
                  </EmptyTitle>
                  <EmptyDescription>
                    <Trans>
                      Add AI model, payment gateway, or sandbox credentials to run your SaaS.
                    </Trans>
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white shadow-xs">
                {data.saved.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium">{item.label}</p>
                        <Badge variant="outline">{item.provider}</Badge>
                        <Badge variant="secondary">{categoryLabels[item.category]}</Badge>
                        {item.isDefault ? (
                          <Badge variant="default">
                            <Trans>Default</Trans>
                          </Badge>
                        ) : null}
                        {!item.enabled ? (
                          <Badge variant="outline">
                            <Trans>Disabled</Trans>
                          </Badge>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-body-xs text-muted-foreground">
                        {item.keyHint ? <span>{item.keyHint}</span> : null}
                        <span>
                          {item.lastVerifiedAt
                            ? t`Verified ${formatShortDate(item.lastVerifiedAt)}`
                            : t`Not verified yet`}
                        </span>
                        {item.lastError ? <span>{item.lastError}</span> : null}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {item.category === "ai_model" && !item.isDefault ? (
                        <Button
                          variant="secondary"
                          size="xs"
                          className="rounded-lg"
                          disabled={makeDefaultSave.pending}
                          onClick={() => makeDefaultSave.run(item)}
                        >
                          <Star className="size-3" aria-hidden />
                          <Trans>Set default</Trans>
                        </Button>
                      ) : null}
                      <Button
                        variant="secondary"
                        size="xs"
                        className="rounded-lg"
                        disabled={testSave.pending}
                        onClick={() => testSave.run(item.id)}
                      >
                        <Trans>Test</Trans>
                      </Button>
                      <Button
                        variant="secondary"
                        size="xs"
                        className="rounded-lg"
                        onClick={() => {
                          const pInfo = providers.find(
                            (p) => p.category === item.category && p.provider === item.provider,
                          );
                          setDraft(draftFromSaved(item, pInfo, data.defaultModelId));
                        }}
                      >
                        <Trans>Edit</Trans>
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className="rounded-lg"
                        aria-label={t`Delete credential`}
                        onClick={() => setDeletingId(item.id)}
                      >
                        <Trash2 className="size-3.5 text-muted-foreground" aria-hidden />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <SectionHeading>
                <Trans>Supported platform providers</Trans>
              </SectionHeading>
              <div className="w-full sm:w-64">
                <ListSearchInput
                  query={providerSearch}
                  setQuery={setProviderSearch}
                  label={t`Search providers`}
                  placeholder={t`Search LLM or provider`}
                />
              </div>
            </div>

            <ToggleGroup
              variant="segmented"
              spacing={1}
              size="sm"
              className="flex flex-wrap"
              value={[providerFilter]}
              onValueChange={(next) => {
                const chosen = next[0] as ProviderFilter | undefined;
                if (chosen) setProviderFilter(chosen);
              }}
            >
              {activeCategoryTabs.map((key) => {
                const count =
                  key === "all"
                    ? providers.length
                    : providers.filter((p) => p.category === key).length;
                const label = key === "all" ? t`All` : categoryLabels[key];
                return (
                  <ToggleGroupItem key={key} value={key}>
                    {label} ({count})
                  </ToggleGroupItem>
                );
              })}
            </ToggleGroup>

            {visibleProviders.length === 0 ? (
              <Empty className="rounded-lg border border-slate-200 bg-white py-10">
                <EmptyHeader>
                  <EmptyTitle>
                    <Trans>No matching providers</Trans>
                  </EmptyTitle>
                  <EmptyDescription>
                    <Trans>Try switching category tabs or clearing your search.</Trans>
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {visibleProviders.map((provider) => (
                  <Card
                    key={`${provider.category}:${provider.provider}`}
                    size="sm"
                    className="rounded-lg border-slate-200 bg-white text-slate-900 shadow-xs"
                  >
                    <CardHeader className="rounded-t-lg pb-2">
                      <div className="flex items-center justify-between gap-2">
                        <CardTitle className="text-body">{provider.label}</CardTitle>
                        <Badge variant="outline">{categoryLabels[provider.category]}</Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-1.5">
                        <Badge variant={provider.vaultConfigured ? "default" : "outline"}>
                          {provider.vaultConfigured ? t`Vault active` : t`No vault key`}
                        </Badge>
                        {provider.envConfigured ? (
                          <Badge variant="secondary">
                            <Trans>Env set</Trans>
                          </Badge>
                        ) : null}
                      </div>
                      <Button
                        variant="secondary"
                        size="xs"
                        className="rounded-lg"
                        onClick={() => openDraftForProvider(provider)}
                      >
                        <Trans>Configure</Trans>
                      </Button>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      <Dialog open={Boolean(draft)} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent
          data-theme="light"
          className="max-h-[90dvh] overflow-y-auto rounded-lg sm:max-w-lg"
        >
          <DialogHeader>
            <DialogTitle>
              {draft?.id ? <Trans>Edit credential</Trans> : <Trans>Add credential</Trans>}
            </DialogTitle>
          </DialogHeader>
          {draft ? (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                upsertSave.run(draft);
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="cred-category">
                    <Trans>Category</Trans>
                  </FieldLabel>
                  <OptionSelect
                    id="cred-category"
                    size="sm"
                    value={draft.category}
                    onValueChange={(v) => {
                      const cat = v as CredentialCategory;
                      const match = data?.providers.find((p) => p.category === cat);
                      setDraft({
                        ...draft,
                        category: cat,
                        provider: match?.provider ?? draft.provider,
                        allowedModels: [],
                        defaultModelId: match?.availableModels?.[0]?.id ?? "",
                      });
                    }}
                    options={CATEGORIES.map((c) => ({ value: c, label: categoryLabels[c] }))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="cred-provider">
                    <Trans>Provider</Trans>
                  </FieldLabel>
                  {providersForDraftCategory.length > 0 ? (
                    <OptionSelect
                      id="cred-provider"
                      size="sm"
                      value={draft.provider}
                      onValueChange={(v) => {
                        const match = providersForDraftCategory.find((p) => p.provider === v);
                        setDraft({
                          ...draft,
                          provider: v,
                          allowedModels: [],
                          defaultModelId: match?.availableModels?.[0]?.id ?? "",
                        });
                      }}
                      options={providersForDraftCategory.map((p) => ({
                        value: p.provider,
                        label: p.label,
                      }))}
                    />
                  ) : (
                    <Input
                      id="cred-provider"
                      size="sm"
                      value={draft.provider}
                      onChange={(e) => setDraft({ ...draft, provider: e.target.value })}
                      required
                    />
                  )}
                </Field>
              </div>

              <Field>
                <FieldLabel htmlFor="cred-label">
                  <Trans>Label</Trans>
                </FieldLabel>
                <Input
                  id="cred-label"
                  size="sm"
                  value={draft.label}
                  onChange={(e) => setDraft({ ...draft, label: e.target.value })}
                  placeholder={t`Production key`}
                  required
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="cred-secret">
                  {draft.id ? (
                    <Trans>New API key / secret (leave blank to keep existing)</Trans>
                  ) : (
                    <Trans>API key / secret</Trans>
                  )}
                </FieldLabel>
                <Input
                  id="cred-secret"
                  size="sm"
                  type="password"
                  value={draft.secretValue}
                  onChange={(e) => setDraft({ ...draft, secretValue: e.target.value })}
                  required={!draft.id}
                />
              </Field>

              {draft.category === "billing" ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="cred-secondary">
                      <Trans>Key ID / publishable identifier</Trans>
                    </FieldLabel>
                    <Input
                      id="cred-secondary"
                      size="sm"
                      placeholder={draft.provider === "razorpay" ? "rzp_live_..." : undefined}
                      value={draft.secondarySecret}
                      onChange={(e) => setDraft({ ...draft, secondarySecret: e.target.value })}
                      required={!draft.id && draft.provider === "razorpay"}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="cred-webhook">
                      <Trans>Webhook secret</Trans>
                    </FieldLabel>
                    <Input
                      id="cred-webhook"
                      size="sm"
                      type="password"
                      value={draft.webhookSecret}
                      onChange={(e) => setDraft({ ...draft, webhookSecret: e.target.value })}
                      required={!draft.id}
                    />
                  </Field>
                </div>
              ) : null}

              {draft.category === "ai_model" ? (
                <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  {draftProviderInfo?.availableModels?.length ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <FieldLabel>
                          <Trans>Allowed models (optional: blank allows all)</Trans>
                        </FieldLabel>
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            className="rounded-lg"
                            onClick={() =>
                              setDraft({
                                ...draft,
                                allowedModels:
                                  draftProviderInfo.availableModels?.map((m) => m.id) ?? [],
                              })
                            }
                          >
                            <Trans>Select all</Trans>
                          </Button>
                          {draft.allowedModels.length > 0 ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              className="rounded-lg"
                              onClick={() => setDraft({ ...draft, allowedModels: [] })}
                            >
                              <Trans>Clear</Trans>
                            </Button>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">
                        {draftProviderInfo.availableModels.map((model) => {
                          const picked = draft.allowedModels.includes(model.id);
                          return (
                            <Button
                              key={model.id}
                              type="button"
                              variant={picked ? "default" : "outline"}
                              size="xs"
                              className={`rounded-lg ${
                                picked ? "bg-orange-600 text-white hover:bg-orange-700" : ""
                              }`}
                              onClick={() => {
                                const nextAllowed = picked
                                  ? draft.allowedModels.filter((id) => id !== model.id)
                                  : [...draft.allowedModels, model.id];
                                setDraft({
                                  ...draft,
                                  allowedModels: nextAllowed,
                                  defaultModelId:
                                    picked && draft.defaultModelId === model.id
                                      ? (nextAllowed[0] ??
                                        draftProviderInfo.availableModels?.[0]?.id ??
                                        "")
                                      : draft.defaultModelId || model.id,
                                });
                              }}
                            >
                              {model.label}
                            </Button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  <Field>
                    <FieldLabel htmlFor="cred-custom-models">
                      <Trans>Custom model IDs (comma-separated, optional)</Trans>
                    </FieldLabel>
                    <Input
                      id="cred-custom-models"
                      size="sm"
                      value={draft.customModelsText}
                      onChange={(e) => setDraft({ ...draft, customModelsText: e.target.value })}
                      placeholder={t`e.g. gpt-4o-mini`}
                    />
                  </Field>

                  {draft.isDefault ? (
                    <Field>
                      <FieldLabel htmlFor="cred-default-model">
                        <Trans>Customer default model</Trans>
                      </FieldLabel>
                      {(() => {
                        const catalogModels = draftProviderInfo?.availableModels ?? [];
                        const candidateModels =
                          draft.allowedModels.length > 0
                            ? catalogModels.filter((m) => draft.allowedModels.includes(m.id))
                            : catalogModels;
                        const customIds = parseCustomModels(draft.customModelsText).filter(
                          (id) => !candidateModels.some((m) => m.id === id),
                        );
                        const modalDefaultOptions = [
                          ...candidateModels.map((m) => ({ value: m.id, label: m.label })),
                          ...customIds.map((id) => ({ value: id, label: id })),
                        ];
                        return modalDefaultOptions.length > 0 ? (
                          <OptionSelect
                            id="cred-default-model"
                            size="sm"
                            value={draft.defaultModelId}
                            onValueChange={(v) => setDraft({ ...draft, defaultModelId: v })}
                            options={modalDefaultOptions}
                          />
                        ) : (
                          <Input
                            id="cred-default-model"
                            size="sm"
                            value={draft.defaultModelId}
                            onChange={(e) => setDraft({ ...draft, defaultModelId: e.target.value })}
                            placeholder={t`Model ID`}
                          />
                        );
                      })()}
                    </Field>
                  ) : null}
                </div>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-3">
                <Field>
                  <FieldLabel htmlFor="cred-priority">
                    <Trans>Priority</Trans>
                  </FieldLabel>
                  <Input
                    id="cred-priority"
                    size="sm"
                    type="number"
                    value={draft.priority}
                    onChange={(e) => setDraft({ ...draft, priority: e.target.value })}
                  />
                </Field>
                <Field orientation="horizontal" className="items-center justify-between pt-5">
                  <FieldLabel htmlFor="cred-enabled">
                    <Trans>Enabled</Trans>
                  </FieldLabel>
                  <Switch
                    id="cred-enabled"
                    checked={draft.enabled}
                    onCheckedChange={(checked) => setDraft({ ...draft, enabled: checked })}
                  />
                </Field>
                <Field orientation="horizontal" className="items-center justify-between pt-5">
                  <FieldLabel htmlFor="cred-default">
                    <Trans>Default</Trans>
                  </FieldLabel>
                  <Switch
                    id="cred-default"
                    checked={draft.isDefault}
                    onCheckedChange={(checked) => setDraft({ ...draft, isDefault: checked })}
                  />
                </Field>
              </div>

              <FormActions>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="rounded-lg"
                  onClick={() => setDraft(null)}
                >
                  <Trans>Cancel</Trans>
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  className="rounded-lg"
                  disabled={upsertSave.pending}
                >
                  <Trans>Save credential</Trans>
                </Button>
              </FormActions>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deletingId)}
        onCancel={() => setDeletingId(null)}
        title={<Trans>Remove credential?</Trans>}
        description={
          <Trans>
            This permanently deletes the encrypted secret from the vault and stops pooled routing
            through it.
          </Trans>
        }
        confirmLabel={<Trans>Delete key</Trans>}
        busy={deleteSave.pending}
        onConfirm={() => {
          if (deletingId) deleteSave.run(deletingId);
        }}
      />
    </AdminLayout>
  );
}
