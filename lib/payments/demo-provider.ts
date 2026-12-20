import type {
  ContributionIntent, ContributionResult, PaymentProvider,
} from "./provider";

const MIN_AMOUNT = 1;
const MAX_AMOUNT = 100_000;

/**
 * Demo provider: validates exactly like a real provider would, then
 * records a simulated contribution. NO card details are ever collected
 * and NO real money moves. UI must label this "Demo contribution — no
 * real money" wherever it is used.
 */
export class DemoPaymentProvider implements PaymentProvider {
  readonly name = "demo";
  readonly isDemo = true;

  async createIntent(input: Parameters<PaymentProvider["createIntent"]>[0])
    : Promise<ContributionIntent> {
    // Loop 197: Infinity is not "at least $1" — name the real problem.
    if (!Number.isFinite(input.amount))
      throw new Error("Amount is not a valid number.");
    if (input.amount < MIN_AMOUNT)
      throw new Error("Please enter an amount of at least $1.");
    if (input.amount > MAX_AMOUNT)
      throw new Error("Demo contributions are limited to $100,000.");
    if (!Number.isInteger(input.amount))
      throw new Error(
        "Please enter a whole-dollar amount (whole dollars only — no cents).");
    if (input.campaignStatus !== "live" && input.campaignStatus !== "funded")
      throw new Error("This campaign is not accepting contributions.");
    return {
      id: `demo_intent_${Date.now().toString(36)}`,
      campaignId: input.campaignId, amount: input.amount,
      currency: "USD", status: "requires_confirmation", provider: this.name,
    };
  }
  async confirmIntent(intent: ContributionIntent): Promise<ContributionResult> {
    // A Stripe provider would confirm the PaymentIntent here and only
    // return "completed" after Stripe's webhook confirms the charge.
    return {
      intentId: intent.id, status: "completed", amount: intent.amount,
      message: "Demo contribution recorded — no real money was charged.",
    };
  }
  async refund(intentId: string): Promise<ContributionResult> {
    return {
      intentId, status: "refunded", amount: 0,
      message: "Demo refund recorded — no real money was returned.",
    };
  }
}
export const paymentProvider: PaymentProvider = new DemoPaymentProvider();
