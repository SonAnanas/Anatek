// Bulut yedek hedefleri. Yeni bir hedef (MEGA/Drive/OneDrive doğrudan hesap girişi) eklemek için buraya kayıt eklenir.
export type CloudTarget = { id: string; label: string; implemented: boolean; note: string };
export const CLOUD_TARGETS: CloudTarget[] = [
  { id: "syncedFolder", label: "Bulut klasörü (MEGA, Google Drive, OneDrive, Dropbox)", implemented: true,
    note: "Bilgisayarınızdaki bulut uygulamasının klasörünü seçersiniz; Anatek şifreli yedeği oraya yazar, yükleme işini o uygulama yapar. Hesap şifreniz Anatek'e verilmez." },
  { id: "mega", label: "MEGA (doğrudan hesap girişi)", implemented: false, note: "Hazırlık: geliştirici kaydı ve API anahtarı gerektirir. Şimdilik MEGA masaüstü uygulamasının klasörünü kullanın." },
  { id: "gdrive", label: "Google Drive (doğrudan hesap girişi)", implemented: false, note: "Hazırlık: Google onayı ve API anahtarı gerektirir. Şimdilik Drive masaüstü klasörünü kullanın." },
  { id: "onedrive", label: "OneDrive (doğrudan hesap girişi)", implemented: false, note: "Hazırlık: Microsoft uygulama kaydı gerektirir. Şimdilik OneDrive klasörünü kullanın." },
];
