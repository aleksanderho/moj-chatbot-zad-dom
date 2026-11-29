export function authErrorMessage(error: { code?: string; status?: number } | null) {
  switch (error?.code) {
    case "invalid_credentials": return "Nieprawidłowy e-mail lub hasło.";
    case "user_already_exists":
    case "email_exists": return "Konto z tym adresem e-mail już istnieje. Zaloguj się.";
    case "weak_password": return "Hasło jest za słabe. Użyj co najmniej 8 znaków i wybierz trudniejsze hasło.";
    case "email_not_confirmed": return "Potwierdź adres e-mail, korzystając z linku w wiadomości.";
    case "email_address_invalid": return "Podaj poprawny adres e-mail.";
    case "signup_disabled": return "Zakładanie kont jest obecnie wyłączone.";
    case "over_request_rate_limit":
    case "over_email_send_rate_limit": return "Zbyt wiele prób. Poczekaj chwilę i spróbuj ponownie.";
    default: return "Nie udało się zalogować lub utworzyć konta. Spróbuj ponownie.";
  }
}

export function loginErrorMessage(error: unknown): string {
  if (error === "confirmation") return "Link potwierdzający jest nieprawidłowy lub wygasł. Spróbuj zalogować się ponownie.";
  if (error === "google") return "Logowanie przez Google nie powiodło się lub zostało anulowane. Spróbuj ponownie.";
  return "";
}
