// Giờ hiện tại theo máy người dùng, đúng định dạng của ô <input type="datetime-local">.
export function nowForInput(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
