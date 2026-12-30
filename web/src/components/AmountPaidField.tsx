import { amountShown, type OwedCents, type TypedAmount } from '../utils/paidAmount';

interface AmountPaidFieldProps {
  owed: OwedCents;
  typed: TypedAmount;
  onType: (amount: string) => void;
}

/** What is about to be booked. It is filled in when the server knows what the entry owes, and typed when it doesn't. */
export function AmountPaidField({ owed, typed, onType }: AmountPaidFieldProps) {
  return (
    <label className="block text-left text-sm font-medium text-gray-700">
      Amount paid ($)
      <input
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={amountShown(typed, owed)}
        onChange={(e) => onType(e.target.value)}
        className="mt-1 block w-full rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-base text-gray-900 focus:ring-2 focus:ring-brand-500"
      />
      {owed == null && <span className="mt-1 block font-normal text-gray-600">What this entry owes isn’t known. Type what was paid.</span>}
    </label>
  );
}
