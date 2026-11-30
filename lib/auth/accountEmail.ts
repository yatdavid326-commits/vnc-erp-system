export function displayAccountEmail(email: string): string {
  return email.toLowerCase().endsWith('@accounts.vnc.invalid') ? '' : email;
}
