import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.svelte';

function previewResponse(): Response {
  return new Response(new TextEncoder().encode('png'), {
    status: 200,
    headers: { 'Content-Type': 'image/png', 'X-Render-Token': 'safe-token' },
  });
}

describe('QR generator interface', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(previewResponse()));
  });

  it('exposes labeled controls and accessible preview semantics', async () => {
    render(App);
    expect(screen.getByRole('textbox', { name: 'URL' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Content type' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Switch to dark mode' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Download PNG' })).toBeEnabled());
    expect(screen.getByAltText('Generated QR code preview')).toBeInTheDocument();
  });

  it('persists dark mode without changing QR colors', async () => {
    render(App);
    const foreground = screen.getByRole('textbox', { name: 'Foreground color hex value' });
    expect(foreground).toHaveValue('#000000');
    await fireEvent.click(screen.getByRole('button', { name: 'Switch to dark mode' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.localStorage.getItem('qrcode-theme')).toBe('dark');
    expect(foreground).toHaveValue('#000000');
  });

  it('serializes Micro QR state and applies its safe controls', async () => {
    render(App);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await fireEvent.change(screen.getByRole('combobox', { name: 'Content type' }), {
      target: { value: 'text' },
    });
    await fireEvent.input(screen.getByRole('textbox', { name: 'Text' }), {
      target: { value: 'HELLO' },
    });
    await fireEvent.change(screen.getByRole('combobox', { name: 'Code format' }), {
      target: { value: 'micro' },
    });

    expect(screen.getByRole('combobox', { name: 'Error correction' })).toHaveValue('auto');
    expect(screen.getByRole('combobox', { name: 'Module style' })).toBeDisabled();
    expect(screen.getByLabelText(/^Logo/)).toBeDisabled();
    expect(screen.getByRole('option', { name: 'WiFi hotspot' })).toBeDisabled();
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2), { timeout: 1000 });

    const request = (fetch as ReturnType<typeof vi.fn>).mock.calls[1][1] as RequestInit;
    const body = request.body as FormData;
    expect(JSON.parse(body.get('request') as string)).toMatchObject({
      symbol_type: 'micro',
      payload_type: 'text',
      error_correction: 'auto',
      module_style: 'square',
    });
    await waitFor(() =>
      expect(screen.getByAltText('Generated Micro QR code preview')).toBeInTheDocument(),
    );
  });

  it('clears incompatible content and omits QR settings for additional formats', async () => {
    render(App);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    const content = screen.getByRole('combobox', { name: 'Content type' });
    const format = screen.getByRole('combobox', { name: 'Code format' });
    await fireEvent.change(content, { target: { value: 'geo' } });
    await fireEvent.change(format, { target: { value: 'pdf417' } });

    expect(content).toHaveValue('url');
    expect(screen.getByRole('option', { name: 'Location' })).toBeDisabled();
    expect(screen.queryByRole('combobox', { name: 'Error correction' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Download PNG' })).toBeDisabled();
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    const request = (fetch as ReturnType<typeof vi.fn>).mock.calls[1][1] as RequestInit;
    const body = request.body as FormData;
    const state = JSON.parse(body.get('request') as string);
    expect(state).toMatchObject({ symbol_type: 'pdf417', payload_type: 'url' });
    expect(state).not.toHaveProperty('visual');
    expect(state).not.toHaveProperty('error_correction');
    expect(state).not.toHaveProperty('module_style');
    expect(await screen.findByAltText('Generated PDF417 preview')).toBeInTheDocument();

    await fireEvent.change(format, { target: { value: 'qr' } });
    expect(screen.getByRole('combobox', { name: 'Error correction' })).toHaveValue('M');
    expect(screen.getByRole('option', { name: 'Location' })).toBeEnabled();
  });

  it('keeps an existing WiFi selection invalid when Micro QR is selected', async () => {
    render(App);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    const payloadType = screen.getByRole('combobox', { name: 'Content type' });
    await fireEvent.change(payloadType, { target: { value: 'wifi' } });
    await fireEvent.input(screen.getByRole('textbox', { name: 'Network name (SSID)' }), {
      target: { value: 'Office' },
    });
    await fireEvent.input(screen.getByLabelText('Password'), {
      target: { value: 'password123' },
    });
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2), { timeout: 1000 });

    await fireEvent.change(screen.getByRole('combobox', { name: 'Code format' }), {
      target: { value: 'micro' },
    });
    expect(payloadType).toHaveValue('wifi');
    expect(payloadType).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('WiFi content requires a Standard QR Code.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download PNG' })).toBeDisabled();
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('serializes manual vCard fields and requires Standard QR', async () => {
    render(App);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    const payloadType = screen.getByRole('combobox', { name: 'Content type' });
    await fireEvent.change(payloadType, { target: { value: 'vcard' } });
    await fireEvent.input(screen.getByRole('textbox', { name: 'Given name' }), {
      target: { value: 'Ada' },
    });
    await fireEvent.input(screen.getByRole('textbox', { name: 'Family name' }), {
      target: { value: 'Lovelace' },
    });
    await fireEvent.input(screen.getByRole('textbox', { name: /^Email/ }), {
      target: { value: 'ada@example.com' },
    });
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2), { timeout: 1000 });
    const request = (fetch as ReturnType<typeof vi.fn>).mock.calls[1][1] as RequestInit;
    const body = request.body as FormData;
    expect(JSON.parse(body.get('request') as string)).toMatchObject({
      payload_type: 'vcard',
      payload: {
        given_name: 'Ada',
        family_name: 'Lovelace',
        email: 'ada@example.com',
      },
    });

    await fireEvent.change(screen.getByRole('combobox', { name: 'Code format' }), {
      target: { value: 'micro' },
    });
    expect(payloadType).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('vCards require a Standard QR Code.')).toBeInTheDocument();
  });

  it('imports a vCard into editable fields without uploading the source file', async () => {
    render(App);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await fireEvent.change(screen.getByRole('combobox', { name: 'Content type' }), {
      target: { value: 'vcard' },
    });
    const file = new File(
      [
        'BEGIN:VCARD\r\nVERSION:4.0\r\nFN:Grace Hopper\r\nEMAIL:grace@example.com\r\nNOTE:Private\r\nEND:VCARD\r\n',
      ],
      'grace.vcf',
      { type: 'text/vcard' },
    );
    await fireEvent.change(screen.getByLabelText(/^Import contact/), {
      target: { files: [file] },
    });

    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Given name' })).toHaveValue('Grace Hopper'),
    );
    expect(screen.getByRole('textbox', { name: /^Email/ })).toHaveValue('grace@example.com');
    expect(screen.getByRole('status')).toHaveTextContent('NOTE');
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2), { timeout: 1000 });
    const body = ((fetch as ReturnType<typeof vi.fn>).mock.calls[1][1] as RequestInit)
      .body as FormData;
    expect(body.has('vcard')).toBe(false);
  });

  it('shows field validation and does not render incomplete content', async () => {
    render(App);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await fireEvent.change(screen.getByRole('combobox', { name: 'Content type' }), {
      target: { value: 'text' },
    });
    expect(screen.getByRole('textbox', { name: 'Text' })).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Complete the highlighted fields');
    expect(screen.getByRole('button', { name: 'Download PNG' })).toBeDisabled();
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('rounds high-precision coordinates on blur and in preview requests', async () => {
    render(App);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await fireEvent.change(screen.getByRole('combobox', { name: 'Content type' }), {
      target: { value: 'geo' },
    });
    const latitude = screen.getByRole('textbox', { name: 'Latitude' });
    const longitude = screen.getByRole('textbox', { name: 'Longitude' });
    await fireEvent.input(latitude, { target: { value: '40.71281234567890' } });
    await fireEvent.input(longitude, { target: { value: '-74.00601250000000' } });
    await fireEvent.blur(latitude);
    await fireEvent.blur(longitude);

    expect(latitude).toHaveValue('40.712812');
    expect(longitude).toHaveValue('-74.006013');
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2), { timeout: 1000 });

    const request = (fetch as ReturnType<typeof vi.fn>).mock.calls[1][1] as RequestInit;
    const body = request.body as FormData;
    expect(JSON.parse(body.get('request') as string).payload).toEqual({
      latitude: '40.712812',
      longitude: '-74.006013',
    });
  });

  it('aborts stale previews and disables stale downloads immediately', async () => {
    let firstSignal: AbortSignal | undefined;
    const fetchMock = vi
      .fn()
      .mockImplementationOnce((_url: string, init: RequestInit) => {
        firstSignal = init.signal as AbortSignal;
        return new Promise<Response>((_resolve, reject) => {
          firstSignal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        });
      })
      .mockResolvedValue(previewResponse());
    vi.stubGlobal('fetch', fetchMock);
    render(App);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await fireEvent.input(screen.getByRole('textbox', { name: 'URL' }), {
      target: { value: 'https://example.org' },
    });
    expect(firstSignal?.aborted).toBe(true);
    expect(screen.getByRole('button', { name: 'Download PNG' })).toBeDisabled();
    await waitFor(
      () => expect(screen.getByRole('button', { name: 'Download PNG' })).toBeEnabled(),
      { timeout: 1000 },
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
