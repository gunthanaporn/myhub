import { trLocale, type Locale } from '../i18n/types.ts';
import type { SchemaSupabaseClient } from '../supabase/client.ts';
import {
  deserializeLoanWorkspaceRow,
  extractWorkspaceRevision,
  isMissingColumnError,
  LOAN_WORKSPACE_LEGACY_SELECT_COLUMNS,
  LOAN_WORKSPACE_SELECT_COLUMNS,
  serializeLoanWorkspaceRow,
  type LoanWorkspaceDbRow,
} from '../condoloan/storage.ts';
import type { CondoLoanState } from '../condoloan/types.ts';

export interface LoadedLoanWorkspace {
  state: CondoLoanState | null;
  revision: number | null;
  updatedAt: string | null;
  schemaMode: 'metadata' | 'legacy';
  error: string | null;
  tableReady: boolean;
}

/**
 * Fetches a user's CondoLoan workspace from `condoloan.loan_workspaces`,
 * reading the dedicated `metadata` and `revision` columns with automatic fallback
 * to legacy schemas that have not yet run migration 06.
 */
export async function fetchLoanWorkspaceRow(
  client: SchemaSupabaseClient,
  userId: string,
  locale: Locale = 'th'
): Promise<LoadedLoanWorkspace> {
  const primary = await client
    .from('loan_workspaces')
    .select(LOAN_WORKSPACE_SELECT_COLUMNS)
    .eq('user_id', userId)
    .maybeSingle();

  if (!primary.error) {
    if (!primary.data) {
      return {
        state: null,
        revision: null,
        updatedAt: null,
        schemaMode: 'metadata',
        error: null,
        tableReady: true,
      };
    }
    const row = primary.data as unknown as LoanWorkspaceDbRow;
    const state = deserializeLoanWorkspaceRow(row);
    return {
      state,
      revision: extractWorkspaceRevision(row) ?? 1,
      updatedAt: row.updated_at ? String(row.updated_at) : state?.updatedAt ?? null,
      schemaMode: 'metadata',
      error: state ? null : trLocale(locale, 'ข้อมูลสินเชื่อที่บันทึกไว้ใน Supabase ไม่สมบูรณ์', 'Loan data saved in Supabase is incomplete or invalid.', '保存在 Supabase 中的房贷数据不完整或无效。'),
      tableReady: true,
    };
  }

  if (isMissingColumnError(primary.error.message)) {
    const legacy = await client
      .from('loan_workspaces')
      .select(LOAN_WORKSPACE_LEGACY_SELECT_COLUMNS)
      .eq('user_id', userId)
      .maybeSingle();

    if (!legacy.error) {
      if (!legacy.data) {
        return {
          state: null,
          revision: null,
          updatedAt: null,
          schemaMode: 'legacy',
          error: null,
          tableReady: true,
        };
      }
      const row = legacy.data as unknown as LoanWorkspaceDbRow;
      const state = deserializeLoanWorkspaceRow(row);
      return {
        state,
        revision: null,
        updatedAt: row.updated_at ? String(row.updated_at) : state?.updatedAt ?? null,
        schemaMode: 'legacy',
        error: state ? null : trLocale(locale, 'ข้อมูลสินเชื่อที่บันทึกไว้ใน Supabase ไม่สมบูรณ์', 'Loan data saved in Supabase is incomplete or invalid.', '保存在 Supabase 中的房贷数据不完整或无效。'),
        tableReady: true,
      };
    }

    return {
      state: null,
      revision: null,
      updatedAt: null,
      schemaMode: 'legacy',
      error: legacy.error.message,
      tableReady: false,
    };
  }

  return {
    state: null,
    revision: null,
    updatedAt: null,
    schemaMode: 'metadata',
    error: primary.error.message,
    tableReady: false,
  };
}

export type SaveLoanWorkspaceResult =
  | {
      status: 'saved';
      revision: number | null;
      updatedAt: string;
      schemaMode: 'metadata' | 'legacy';
    }
  | {
      status: 'conflict';
      remoteState: CondoLoanState | null;
      remoteRevision: number | null;
      remoteUpdatedAt: string | null;
    }
  | {
      status: 'error';
      error: string;
    };

/**
 * Saves a CondoLoan workspace with Optimistic Concurrency Control (`revision`).
 * - If `expectedRevision === null`: inserts a new row with `revision = 1` (unique violation => conflict).
 * - If `expectedRevision >= 1`: updates only when `revision = expectedRevision` and increments to `expectedRevision + 1`.
 * - If `forceOverwrite === true`: upserts using latest remote revision + 1.
 * - Falls back seamlessly to legacy `__configMeta` upsert when migration 06 has not been applied yet.
 */
export async function saveLoanWorkspaceWithLock(
  client: SchemaSupabaseClient,
  userId: string,
  state: CondoLoanState,
  options: {
    expectedRevision: number | null;
    forceOverwrite?: boolean;
    locale?: Locale;
  }
): Promise<SaveLoanWorkspaceResult> {
  const { expectedRevision, forceOverwrite = false, locale = 'th' } = options;

  if (forceOverwrite) {
    const latest = await fetchLoanWorkspaceRow(client, userId, locale);
    if (!latest.tableReady && latest.error) {
      return { status: 'error', error: latest.error };
    }
    if (latest.schemaMode === 'legacy') {
      return saveLegacyUpsert(client, userId, state);
    }
    const nextRevision = (latest.revision ?? 0) + 1;
    const payload = serializeLoanWorkspaceRow(userId, state, {
      mode: 'metadata',
      revision: nextRevision,
    });
    const { data, error } = await client
      .from('loan_workspaces')
      .upsert(payload, { onConflict: 'user_id' })
      .select('revision, updated_at')
      .single();

    if (error) {
      if (isMissingColumnError(error.message)) {
        return saveLegacyUpsert(client, userId, state);
      }
      return { status: 'error', error: error.message };
    }

    return {
      status: 'saved',
      revision: extractWorkspaceRevision(data as unknown as LoanWorkspaceDbRow) ?? nextRevision,
      updatedAt: String((data as Record<string, unknown>)?.updated_at ?? new Date().toISOString()),
      schemaMode: 'metadata',
    };
  }

  if (expectedRevision === null) {
    const payload = serializeLoanWorkspaceRow(userId, state, {
      mode: 'metadata',
      revision: 1,
    });
    const { data, error } = await client
      .from('loan_workspaces')
      .insert(payload)
      .select('revision, updated_at')
      .single();

    if (!error && data) {
      return {
        status: 'saved',
        revision: extractWorkspaceRevision(data as unknown as LoanWorkspaceDbRow) ?? 1,
        updatedAt: String((data as Record<string, unknown>)?.updated_at ?? new Date().toISOString()),
        schemaMode: 'metadata',
      };
    }

    if (error && isMissingColumnError(error.message)) {
      return saveLegacyUpsert(client, userId, state);
    }

    // PostgreSQL unique violation (23505) => another device created the workspace concurrently
    if (error && (error.code === '23505' || /duplicate key/i.test(error.message))) {
      const remote = await fetchLoanWorkspaceRow(client, userId, locale);
      return {
        status: 'conflict',
        remoteState: remote.state,
        remoteRevision: remote.revision,
        remoteUpdatedAt: remote.updatedAt,
      };
    }

    return {
      status: 'error',
      error:
        error?.message ??
        trLocale(locale, 'บันทึกข้อมูลสินเชื่อไม่สำเร็จ', 'Failed to save loan data.', '保存房贷数据失败。'),
    };
  }

  const nextRevision = expectedRevision + 1;
  const payload = serializeLoanWorkspaceRow(userId, state, {
    mode: 'metadata',
    revision: nextRevision,
  });
  const updateBody = { ...payload };
  delete updateBody.user_id;

  const { data, error } = await client
    .from('loan_workspaces')
    .update(updateBody)
    .eq('user_id', userId)
    .eq('revision', expectedRevision)
    .select('revision, updated_at')
    .maybeSingle();

  if (error) {
    if (isMissingColumnError(error.message)) {
      return saveLegacyUpsert(client, userId, state);
    }
    return { status: 'error', error: error.message };
  }

  if (!data) {
    // Either another device already bumped `revision`, or the row was deleted remotely.
    const remote = await fetchLoanWorkspaceRow(client, userId, locale);
    if (remote.tableReady && remote.state === null && remote.revision === null) {
      // Row does not exist on server; insert fresh with revision 1
      return saveLoanWorkspaceWithLock(client, userId, state, {
        expectedRevision: null,
        forceOverwrite: false,
        locale,
      });
    }
    return {
      status: 'conflict',
      remoteState: remote.state,
      remoteRevision: remote.revision,
      remoteUpdatedAt: remote.updatedAt,
    };
  }

  return {
    status: 'saved',
    revision: extractWorkspaceRevision(data as unknown as LoanWorkspaceDbRow) ?? nextRevision,
    updatedAt: String((data as Record<string, unknown>)?.updated_at ?? new Date().toISOString()),
    schemaMode: 'metadata',
  };
}

async function saveLegacyUpsert(
  client: SchemaSupabaseClient,
  userId: string,
  state: CondoLoanState
): Promise<SaveLoanWorkspaceResult> {
  const payload = serializeLoanWorkspaceRow(userId, state, { mode: 'legacy' });
  const { data, error } = await client
    .from('loan_workspaces')
    .upsert(payload, { onConflict: 'user_id' })
    .select('updated_at')
    .single();

  if (error) {
    return { status: 'error', error: error.message };
  }
  return {
    status: 'saved',
    revision: null,
    updatedAt: String((data as Record<string, unknown>)?.updated_at ?? new Date().toISOString()),
    schemaMode: 'legacy',
  };
}
