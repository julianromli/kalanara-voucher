import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useForm, useWatch } from "react-hook-form";
import { VoucherDeliveryFields } from "@/components/checkout/voucher-delivery-fields";
import { DeliveryMethod, SendTo } from "@/lib/types";

function Harness() {
  const { register, control } = useForm({
    defaultValues: { sendTo: SendTo.PURCHASER, name: "", msg: "", phone: "", email: "" },
  });
  const sendTo = useWatch({ control, name: "sendTo" });
  return (
    <VoucherDeliveryFields
      idPrefix="test"
      sendTo={sendTo}
      deliveryMethod={DeliveryMethod.EMAIL}
      senderMessage=""
      registerSendTo={() => register("sendTo")}
      recipientNameRegistration={register("name")}
      senderMessageRegistration={register("msg")}
      recipientPhoneRegistration={register("phone")}
      recipientEmailRegistration={register("email")}
      showRecipientPhone={false}
      showRecipientEmail={false}
      onIncludeWhatsAppChange={() => {}}
    />
  );
}

describe("VoucherDeliveryFields recipient selector", () => {
  it("uses the shared choice-option selected state and keeps the other neutral", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    expect(screen.getByRole("radiogroup", { name: "Voucher ini untuk siapa?" })).toBeInTheDocument();

    const self = screen.getByRole("radio", { name: "Untuk saya" });
    const other = screen.getByRole("radio", { name: "Untuk orang lain" });
    expect(self.closest("label")).toHaveClass("choice-option");
    expect(self.closest("label")).toHaveAttribute("data-selected", "true");
    expect(other.closest("label")).toHaveAttribute("data-selected", "false");

    await user.click(other);
    expect(other.closest("label")).toHaveAttribute("data-selected", "true");
    expect(self.closest("label")).toHaveAttribute("data-selected", "false");
  });

  it("moves the selection with arrow keys (native radio group)", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    const self = screen.getByRole("radio", { name: "Untuk saya" });
    self.focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "Untuk orang lain" })).toBeChecked();
  });
});
