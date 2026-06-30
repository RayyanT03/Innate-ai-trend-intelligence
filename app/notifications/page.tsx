import NotificationsClient from "./NotificationsClient";
import { loadDeepDiveRefreshNotificationLedger } from "@/lib/deep-dive-refresh-notifications";
import { filterDeepDiveRefreshNotificationLedgerForClient } from "@/lib/deep-dive-target-safety";

export const dynamic = "force-dynamic";

export default async function NotificationsPage() {
  const ledger = await loadDeepDiveRefreshNotificationLedger();
  const safeLedger = await filterDeepDiveRefreshNotificationLedgerForClient(ledger);
  return <NotificationsClient ledger={safeLedger} />;
}
