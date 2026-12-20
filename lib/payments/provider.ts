import type { CampaignStatus, ContributionStatus } from "../types";

/**
 * Payment provider interface — the ONLY simulated step in Hopevia.
 *
 * Owner principle: build like a real project. Everything else (database,
 * auth, lifecycle, dashboards) is real; only charging money is simulated
 * for the internship. A future StripePaymentProvider implements this same
 * interface (create intent -> confirm with Stripe -> record result) and
 * replaces DemoPaymentProvider without touching any page or table.
 */
export interface ContributionIntent {
  id: string; campaignId: string; amount: number; currency: "USD";
  status: "requires_confirmation" | "completed" | "failed";
  provider: string;
}
export interface ContributionResult {
  intentId: string; status: ContributionStatus;
  amount: number; message: string;
}
export interface PaymentProvider {
  readonly name: string;
  readonly isDemo: boolean;
  createIntent(input: {
    campaignId: string; campaignStatus: CampaignStatus;
    amount: number; supporterName: string; isAnonymous: boolean;
    // Loop 176: pass through to the real provider's idempotency layer
    // (e.g. Stripe's Idempotency-Key header) when one is connected.
    idempotencyKey: string | null;
  }): Promise<ContributionIntent>;
  confirmIntent(intent: ContributionIntent): Promise<ContributionResult>;
  refund(intentId: string): Promise<ContributionResult>;
}
