// SMS sağlayıcıları. Yeni sağlayıcı eklemek için buraya bir kayıt eklenir; gönderim kodu değişmez.
import { checkImConnection, sendViaIletiMerkezi, type SendResult } from "./sms-provider";

export type ProviderId = "iletimerkezi" | "mesajussu";
export type ProviderCfg = { key: string; hash: string; sender: string };
export interface SmsProvider {
  id: ProviderId; label: string; implemented: boolean; note: string;
  send(cfg: ProviderCfg, phone: string, text: string): Promise<SendResult>;
  check(cfg: ProviderCfg): Promise<Awaited<ReturnType<typeof checkImConnection>>>;
}
export const DEFAULT_PROVIDER: ProviderId = "iletimerkezi";
const notReady = "Turkcell Mesajussu desteği henüz etkin değil. Şimdilik İleti Merkezi'ni seçin.";
export const PROVIDERS: Record<ProviderId, SmsProvider> = {
  iletimerkezi: {
    id: "iletimerkezi", label: "İleti Merkezi", implemented: true, note: "Hazır ve test edildi.",
    send: (c, p, t) => sendViaIletiMerkezi(c, p, t),
    check: (c) => checkImConnection({ key: c.key, hash: c.hash }),
  },
  mesajussu: {
    id: "mesajussu", label: "Turkcell Mesajussu (hazırlık)", implemented: false, note: "Henüz etkin değil; yapı hazır.",
    send: async () => ({ ok: false, error: notReady } as SendResult),
    check: async () => ({ ok: false, error: notReady } as Awaited<ReturnType<typeof checkImConnection>>),
  },
};
export function getProvider(id: string | undefined): SmsProvider { return PROVIDERS[id as ProviderId] ?? PROVIDERS[DEFAULT_PROVIDER]; }
export const providerList = () => Object.values(PROVIDERS);
