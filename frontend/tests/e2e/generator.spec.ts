import { expect, test, type Page } from '@playwright/test';

const pixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGNgYAAAAAMAASsJTYQAAAAASUVORK5CYII=',
  'base64',
);

async function mockApi(page: Page): Promise<void> {
  await page.route('**/api/preview', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'image/png',
      headers: { 'X-Render-Token': 'browser-token' },
      body: pixel,
    });
  });
  await page.route('**/api/download', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'image/png',
      headers: { 'Content-Disposition': 'attachment; filename="qrcode-url.png"' },
      body: pixel,
    });
  });
}

test.beforeEach(async ({ page }) => {
  await mockApi(page);
  await page.goto('/');
  await expect(page.getByAltText('Generated QR code preview')).toBeVisible();
});

test('generates a URL code and downloads the validated state', async ({ page }) => {
  await page.getByRole('textbox', { name: 'URL' }).fill('https://example.org/docs');
  await expect(page.getByRole('button', { name: 'Download PNG' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Download PNG' })).toBeEnabled();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PNG' }).click();
  expect((await download).suggestedFilename()).toBe('qrcode-url.png');
});

test('generates and downloads an explicit Micro QR code', async ({ page }) => {
  await page.getByRole('combobox', { name: 'Content type' }).selectOption('text');
  await page.getByRole('textbox', { name: 'Text' }).fill('HELLO');
  await page.getByRole('combobox', { name: 'Code format' }).selectOption('micro');
  await expect(page.getByRole('combobox', { name: 'Error correction' })).toHaveValue('auto');
  await expect(page.getByAltText('Generated Micro QR code preview')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PNG' }).click();
  expect((await download).suggestedFilename()).toBe('micro-qrcode-text.png');
});

test('previews and downloads each additional barcode format', async ({ page }) => {
  const format = page.getByRole('combobox', { name: 'Code format' });
  for (const [value, name, filename] of [
    ['data_matrix', 'Data Matrix', 'data-matrix-url.png'],
    ['pdf417', 'PDF417', 'pdf417-url.png'],
    ['aztec', 'Aztec', 'aztec-url.png'],
  ]) {
    await format.selectOption(value);
    await expect(page.getByRole('combobox', { name: 'Error correction' })).toBeHidden();
    await expect(page.getByAltText(`Generated ${name} preview`)).toBeVisible();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download PNG' }).click();
    expect((await download).suggestedFilename()).toBe(filename);
  }
});

test('validates each first-release payload workflow', async ({ page }) => {
  const type = page.getByRole('combobox', { name: 'Content type' });

  await type.selectOption('geo');
  await page.getByRole('textbox', { name: 'Latitude' }).fill('40.7128');
  await page.getByRole('textbox', { name: 'Longitude' }).fill('-74.0060');
  await expect(page.getByRole('button', { name: 'Download PNG' })).toBeEnabled();

  await type.selectOption('text');
  await page.getByRole('textbox', { name: 'Text' }).fill('Accessible plain text');
  await expect(page.getByRole('button', { name: 'Download PNG' })).toBeEnabled();

  await type.selectOption('wifi');
  await page.getByRole('textbox', { name: 'Network name (SSID)' }).fill('Office');
  await page.getByLabel('Password').fill('password123');
  await expect(page.getByRole('button', { name: 'Download PNG' })).toBeEnabled();
});

test('imports an editable single-contact vCard', async ({ page }) => {
  await page.getByRole('combobox', { name: 'Content type' }).selectOption('vcard');
  await page.getByLabel(/^Import contact/).setInputFiles({
    name: 'ada.vcf',
    mimeType: 'text/vcard',
    buffer: Buffer.from(
      'BEGIN:VCARD\r\nVERSION:3.0\r\nN:Lovelace;Ada;;;\r\nFN:Ada Lovelace\r\nEMAIL:ada@example.com\r\nEND:VCARD\r\n',
    ),
  });

  await expect(page.getByRole('textbox', { name: 'Given name' })).toHaveValue('Ada');
  await page.getByRole('textbox', { name: 'Work title' }).fill('Mathematician');
  await expect(page.getByRole('button', { name: 'Download PNG' })).toBeEnabled();
  await expect(page.getByRole('status')).toContainText('Contact imported');
});

test('keeps theme changes separate from generated colors', async ({ page }) => {
  const foreground = page.getByRole('textbox', { name: 'Foreground color hex value' });
  await expect(foreground).toHaveValue('#000000');
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(foreground).toHaveValue('#000000');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('offers keyboard access and a single-column mobile layout', async ({ page }, testInfo) => {
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to code settings' })).toBeFocused();
  if (testInfo.project.name === 'mobile-chromium') {
    const workspace = page.locator('.workspace');
    await expect(workspace).toHaveCSS('grid-template-columns', /\d+(\.\d+)?px/);
  }
});
