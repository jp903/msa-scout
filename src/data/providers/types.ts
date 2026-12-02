// SPDX-License-Identifier: AGPL-3.0-only
// Paid-data seams. Interfaces only; no calls are made without a user-supplied key.

export interface RentComp {
  address?: string;
  monthlyRent: number;
  bedrooms?: number;
  sqft?: number;
  sourceUrl?: string;
}

export interface RentCompProvider {
  readonly name: string;
  isConfigured(): boolean;
  rentComps(zip: string, bedrooms: number): Promise<RentComp[]>;
}

export interface ValueProvider {
  readonly name: string;
  isConfigured(): boolean;
  estimateValue(address: string): Promise<{ value: number; low?: number; high?: number } | null>;
}
