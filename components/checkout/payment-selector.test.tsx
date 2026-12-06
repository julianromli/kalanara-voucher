import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { PaymentSelector } from "@/components/checkout/payment-selector";
import type {
  ScalevAvailableCheckoutConfig,
  ScalevPaymentMethod,
  ScalevPaymentOption,
} from "@/lib/scalev/types";

const options: ScalevPaymentOption[] = [
  { code: "qris", label: "QRIS" },
  { code: "ovo", label: "OVO" },
  { code: "va", label: "Virtual Account", subMethods: ["BCA"] },
];

const config: ScalevAvailableCheckoutConfig = {
  availability: "available",
  storeUniqueId: "test-store",
  paymentOptions: options,
};

function Harness({ initial = "qris" as ScalevPaymentMethod }) {
  const [method, setMethod] = useState<ScalevPaymentMethod | null>(initial);
  const selected = options.find((option) => option.code === method) ?? null;
  return (
    <PaymentSelector
      idPrefix="test"
      paymentConfig={config}
      paymentError={null}
      paymentMethod={method}
      subPaymentMethod=""
      paymentOptions={options}
      selectedPaymentOption={selected}
      isLoading={false}
      onPaymentMethodChange={setMethod}
      onSubPaymentMethodChange={() => {}}
      onRetry={async () => {}}
    />
  );
}

describe("PaymentSelector selected state", () => {
  it("marks the chosen method as selected and keeps others neutral", () => {
    render(<Harness initial="qris" />);

    const group = screen.getByRole("radiogroup", { name: "Metode pembayaran" });
    expect(group).toBeInTheDocument();

    const qris = screen.getByRole("radio", { name: /qris/i });
    const ovo = screen.getByRole("radio", { name: /ovo/i });

    expect(qris).toBeChecked();
    expect(ovo).not.toBeChecked();
    expect(qris.closest("label")).toHaveAttribute("data-selected", "true");
    expect(ovo.closest("label")).toHaveAttribute("data-selected", "false");
    expect(screen.getByText("Paling mudah")).toBeInTheDocument();
  });

  it("moves selection with a click and with arrow keys", async () => {
    const user = userEvent.setup();
    render(<Harness initial="qris" />);

    const qris = screen.getByRole("radio", { name: /qris/i });
    const ovo = screen.getByRole("radio", { name: /ovo/i });

    await user.click(ovo);
    expect(ovo).toBeChecked();
    expect(qris).not.toBeChecked();
    expect(ovo.closest("label")).toHaveAttribute("data-selected", "true");

    ovo.focus();
    await user.keyboard("{ArrowDown}");
    const va = screen.getByRole("radio", { name: /virtual account/i });
    expect(va).toBeChecked();
  });
});

describe("PaymentSelector virtual account banks", () => {
  it("shows the bank name buyers know, not the internal code", () => {
    const vaOption: ScalevPaymentOption = {
      code: "va",
      label: "Virtual Account",
      subMethods: ["BCA", "CIMB"],
    };
    render(
      <PaymentSelector
        idPrefix="va"
        paymentConfig={config}
        paymentError={null}
        paymentMethod="va"
        subPaymentMethod="CIMB"
        paymentOptions={[vaOption]}
        selectedPaymentOption={vaOption}
        isLoading={false}
        onPaymentMethodChange={() => {}}
        onSubPaymentMethodChange={() => {}}
        onRetry={async () => {}}
      />
    );

    expect(screen.getByRole("combobox")).toHaveTextContent("CIMB Niaga");
  });
});
