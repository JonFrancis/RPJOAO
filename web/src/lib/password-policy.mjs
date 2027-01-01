export function passwordChangeError(currentPassword, newPassword, confirmation) {
  if (!currentPassword) return 'Informe sua senha ou PIN atual.';
  if (newPassword.length < 4) return 'A nova senha precisa ter pelo menos 4 caracteres.';
  if (currentPassword.length > 256 || newPassword.length > 256 || confirmation.length > 256) return 'Use no máximo 256 caracteres.';
  if (newPassword === currentPassword) return 'Escolha uma senha ou PIN diferente do atual.';
  if (newPassword !== confirmation) return 'As senhas não conferem.';
  return null;
}
