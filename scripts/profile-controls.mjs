export async function openProfile(page) {
  const trigger = page.locator('.floating-profile-button');
  await trigger.click();
  return page.getByRole('dialog', { name: await trigger.getAttribute('aria-label'), exact: true });
}

export async function waitForSavedWorkspace(page) {
  const profile = await openProfile(page);
  await profile.getByText('Guardado local', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await profile.waitFor({ state: 'hidden' });
}
