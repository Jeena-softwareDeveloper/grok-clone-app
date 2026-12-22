import type { BillingInPageCheckout } from "@rakazo/contracts";
import { Modal, StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";
import { currentApiBase } from "../../lib/api/api";
import { useMobileTokens } from "../../lib/native/native";

function checkoutHtml(
  checkout: BillingInPageCheckout,
  theme: { color: string; background: string },
): string {
  const description = checkout.description ?? checkout.name;
  const options = {
    key: checkout.keyId,
    ...(checkout.subscriptionId ? { subscription_id: checkout.subscriptionId } : {}),
    ...(checkout.orderId ? { order_id: checkout.orderId } : {}),
    ...(checkout.amountMinor ? { amount: checkout.amountMinor } : {}),
    ...(checkout.currency ? { currency: checkout.currency } : {}),
    name: "Jeenora Desk",
    ...(description ? { description } : {}),
    image: `${currentApiBase()}/icon-192.png`,
    theme: { color: theme.color, backdrop_color: theme.background },
    ...(checkout.email ? { prefill: { email: checkout.email } } : {}),
  };
  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>html,body{margin:0;height:100%}</style>
</head>
<body>
  <script src="https://checkout.razorpay.com/v1/checkout.js"></script>
  <script>
    var options = ${JSON.stringify(options)};
    options.handler = function () {
      window.ReactNativeWebView.postMessage("paid");
    };
    options.modal = {
      ondismiss: function () {
        window.ReactNativeWebView.postMessage("dismissed");
      }
    };
    var checkout = new Razorpay(options);
    checkout.open();
  </script>
</body>
</html>`;
}

export function RazorpayCheckoutModal({
  checkout,
  onDone,
}: {
  checkout: BillingInPageCheckout;
  onDone: (paid: boolean) => void;
}) {
  const tokens = useMobileTokens();
  return (
    <Modal animationType="slide" onRequestClose={() => onDone(false)}>
      <View style={[styles.screen, { backgroundColor: tokens.background }]}>
        <WebView
          originWhitelist={["https://*", "about:blank"]}
          source={{
            html: checkoutHtml(checkout, { color: tokens.primary, background: tokens.background }),
            baseUrl: "https://checkout.razorpay.com",
          }}
          onMessage={(event) => onDone(event.nativeEvent.data === "paid")}
          javaScriptEnabled
          setSupportMultipleWindows={false}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
});
