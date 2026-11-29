<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import {
    previewErrorMessage,
    roundCoordinate,
    validatePayload,
    type FieldErrors,
    type OutputFormat,
    type PayloadType,
    type SymbolType,
    type Theme,
  } from './forms';
  import { readVCardFile } from './vcard';

  const app_name = 'QR Code Generator';
  const symbol_names: Record<SymbolType, string> = {
    qr: 'Standard QR Code',
    micro: 'Micro QR Code',
    data_matrix: 'Data Matrix',
    pdf417: 'PDF417',
    aztec: 'Aztec',
  };
  let symbol_type: SymbolType = 'qr';
  let payload_type: PayloadType = 'url';
  let url = 'https://example.com';
  let latitude = '';
  let longitude = '';
  let text = '';
  let security = 'wpa';
  let ssid = '';
  let password = '';
  let hidden = false;
  let given_name = '';
  let family_name = '';
  let personal_phone = '';
  let email = '';
  let company = '';
  let work_title = '';
  let work_phone = '';
  let fax = '';
  let street = '';
  let city = '';
  let state = '';
  let postal_code = '';
  let country = '';
  let website_url = '';
  let vcard_import_status = '';
  let vcard_input: HTMLInputElement;
  let error_correction = 'M';
  let module_style = 'square';
  let output_format: OutputFormat = 'png';
  let digital_scale = 'standard';
  let pdf_page_size = 'a4';
  let pdf_orientation = 'portrait';
  let pdf_margin_mm = 12;
  let pdf_symbol_size_mm = 100;
  let pdf_caption = '';
  let foreground = '#000000';
  let background = '#FFFFFF';
  let transparent = false;
  let border_type = 'quiet';
  let border_width = 2;
  let border_caption = '';
  let logo_file: File | null = null;
  let logo_input: HTMLInputElement;
  let status_element: HTMLDivElement;
  let preview_url = '';
  let render_token = '';
  let validated_request = '';
  let issue = '';
  let symbol_notice = '';
  let field_errors: FieldErrors = {};
  let pending = false;
  let download_pending = false;
  let theme: Theme = 'light';
  let request_id = 0;
  let preview_timer: ReturnType<typeof setTimeout> | undefined;
  let preview_controller: AbortController | undefined;

  function is_additional_format(type: SymbolType): boolean {
    return type !== 'qr' && type !== 'micro';
  }

  $: is_barcode = is_additional_format(symbol_type);

  function request_state(): Record<string, unknown> {
    const payload =
      payload_type === 'url'
        ? { url }
        : payload_type === 'geo'
          ? { latitude: roundCoordinate(latitude), longitude: roundCoordinate(longitude) }
          : payload_type === 'text'
            ? { text }
            : payload_type === 'vcard'
              ? {
                  given_name,
                  family_name,
                  personal_phone,
                  email,
                  company,
                  work_title,
                  work_phone,
                  fax,
                  street,
                  city,
                  state,
                  postal_code,
                  country,
                  website_url,
                }
              : { security, ssid, password: security === 'open' ? '' : password, hidden };
    return {
      symbol_type,
      payload_type,
      payload,
      ...(is_barcode ? {} : { error_correction, module_style }),
      output_format,
      digital_scale,
      pdf: {
        page_size: pdf_page_size,
        orientation: pdf_orientation,
        margin_mm: pdf_margin_mm,
        symbol_size_mm: pdf_symbol_size_mm,
        caption: pdf_caption,
      },
      visual: is_barcode
        ? undefined
        : {
            foreground,
            background,
            transparent,
            border_type,
            border_width,
            border_caption: border_type === 'label' ? border_caption : '',
          },
    };
  }

  function payload_errors(): FieldErrors {
    const errors = validatePayload({
      payload_type,
      url,
      latitude,
      longitude,
      text,
      security,
      ssid,
      password: security === 'open' ? '' : password,
      given_name,
      family_name,
      personal_phone,
      email,
      company,
      work_title,
      work_phone,
      fax,
      street,
      city,
      state,
      postal_code,
      country,
      website_url,
    });
    if (symbol_type === 'micro' && ['wifi', 'vcard'].includes(payload_type)) {
      errors.payload_type =
        payload_type === 'wifi'
          ? 'WiFi content requires a Standard QR Code.'
          : 'vCards require a Standard QR Code.';
    }
    return errors;
  }

  function vcard_detail_error(): string {
    const fields = [
      'family_name',
      'personal_phone',
      'company',
      'work_title',
      'work_phone',
      'fax',
      'street',
      'city',
      'state',
      'postal_code',
      'country',
    ];
    return fields.map((field) => field_errors[field]).find(Boolean) ?? '';
  }

  function clear_preview(): void {
    if (preview_url) URL.revokeObjectURL(preview_url);
    preview_url = '';
    render_token = '';
    validated_request = '';
  }

  function invalidate_preview(): void {
    request_id += 1;
    preview_controller?.abort();
    preview_controller = undefined;
    pending = false;
    issue = '';
    clear_preview();
  }

  async function response_problem(response: Response): Promise<string> {
    try {
      const problem = (await response.json()) as {
        error?: string;
        issues?: { path: string; message: string }[];
      };
      if (problem.issues?.length) {
        const errors: FieldErrors = {};
        for (const item of problem.issues) {
          const field = item.path.split('.').at(-1) ?? '';
          errors[field] = item.message;
        }
        field_errors = { ...field_errors, ...errors };
        return problem.issues[0].message;
      }
      return previewErrorMessage(response.status, problem.error);
    } catch {
      return previewErrorMessage(response.status);
    }
  }

  async function refresh_preview(): Promise<void> {
    field_errors = payload_errors();
    if (Object.keys(field_errors).length) {
      invalidate_preview();
      issue = 'Complete the highlighted fields to create a preview.';
      return;
    }
    const current_id = ++request_id;
    const request_json = JSON.stringify(request_state());
    preview_controller?.abort();
    const controller = new AbortController();
    preview_controller = controller;
    pending = true;
    issue = '';
    render_token = '';
    validated_request = '';
    const body = new FormData();
    body.set('request', request_json);
    if (logo_file) body.set('logo', logo_file);
    try {
      const response = await fetch('/api/preview', {
        method: 'POST',
        body,
        signal: controller.signal,
      });
      if (current_id !== request_id) return;
      if (!response.ok) {
        clear_preview();
        issue = await response_problem(response);
        return;
      }
      const image = await response.blob();
      if (current_id !== request_id) return;
      clear_preview();
      preview_url = URL.createObjectURL(image);
      render_token = response.headers.get('X-Render-Token') ?? '';
      validated_request = request_json;
      if (!render_token) {
        clear_preview();
        issue = 'The preview response was incomplete. Try again.';
      }
    } catch (error) {
      if (
        current_id === request_id &&
        !(error instanceof DOMException && error.name === 'AbortError')
      ) {
        clear_preview();
        issue = 'Could not reach the QR generator.';
      }
    } finally {
      if (current_id === request_id) {
        pending = false;
        preview_controller = undefined;
      }
    }
  }

  function schedule_preview(): void {
    if (preview_timer) clearTimeout(preview_timer);
    invalidate_preview();
    field_errors = payload_errors();
    if (Object.keys(field_errors).length) {
      issue = 'Complete the highlighted fields to create a preview.';
      return;
    }
    preview_timer = setTimeout(() => void refresh_preview(), 300);
  }

  function round_latitude(): void {
    latitude = roundCoordinate(latitude);
    schedule_preview();
  }

  function round_longitude(): void {
    longitude = roundCoordinate(longitude);
    schedule_preview();
  }

  async function import_vcard(file: File | undefined): Promise<void> {
    if (!file) return;
    vcard_import_status = '';
    try {
      const imported = await readVCardFile(file);
      ({
        given_name,
        family_name,
        personal_phone,
        email,
        company,
        work_title,
        work_phone,
        fax,
        street,
        city,
        state,
        postal_code,
        country,
        website_url,
      } = imported.fields);
      const notices = [];
      if (imported.omittedProperties.length) {
        notices.push(
          `Omitted unsupported or extra properties: ${imported.omittedProperties.join(', ')}.`,
        );
      }
      if (imported.usedFallbackAddress)
        notices.push('The imported address will be labeled as work.');
      vcard_import_status = notices.length
        ? `Contact imported. ${notices.join(' ')}`
        : 'Contact imported. Review the fields before downloading.';
      schedule_preview();
    } catch (error) {
      vcard_import_status =
        error instanceof Error ? error.message : 'Could not import the .vcf file.';
    } finally {
      if (vcard_input) vcard_input.value = '';
    }
  }

  function change_symbol_type(): void {
    symbol_notice = '';
    if (is_additional_format(symbol_type) && payload_type !== 'url' && payload_type !== 'text') {
      payload_type = 'url';
      symbol_notice = 'Content type changed to Website URL.';
    }
    if (symbol_type !== 'qr' && logo_file) {
      logo_file = null;
      if (logo_input) logo_input.value = '';
      const message = 'The logo was removed because logos require Standard QR.';
      symbol_notice = symbol_notice ? `${symbol_notice} ${message}` : message;
    }
    if (symbol_type === 'micro') {
      error_correction = 'auto';
      module_style = 'square';
    } else if (symbol_type === 'qr' && error_correction === 'auto') {
      error_correction = 'M';
    }
    schedule_preview();
  }

  async function announce_issue(message: string): Promise<void> {
    issue = message;
    await tick();
    status_element?.focus();
  }

  async function download(): Promise<void> {
    if (!render_token || !validated_request || download_pending) return;
    const prefix =
      symbol_type === 'qr'
        ? 'qrcode'
        : symbol_type === 'micro'
          ? 'micro-qrcode'
          : symbol_type.replace('_', '-');
    const filename = `${prefix}-${payload_type}.${output_format}`;
    download_pending = true;
    issue = '';
    const body = new FormData();
    body.set('request', validated_request);
    body.set('render_token', render_token);
    if (logo_file) body.set('logo', logo_file);
    try {
      const response = await fetch('/api/download', { method: 'POST', body });
      if (!response.ok) {
        clear_preview();
        await announce_issue(
          response.status === 409
            ? 'The preview is no longer current. Generate it again before downloading.'
            : await response_problem(response),
        );
        return;
      }
      const file = await response.blob();
      const href = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = href;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(href);
    } catch {
      await announce_issue('Could not download the code. Check your connection and try again.');
    } finally {
      download_pending = false;
    }
  }

  function set_theme(next: Theme): void {
    theme = next;
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    window.localStorage.setItem('qrcode-theme', theme);
  }

  function toggle_theme(): void {
    set_theme(theme === 'light' ? 'dark' : 'light');
  }

  function reset(): void {
    symbol_type = 'qr';
    payload_type = 'url';
    url = 'https://example.com';
    latitude = '';
    longitude = '';
    text = '';
    security = 'wpa';
    ssid = '';
    password = '';
    hidden = false;
    given_name = '';
    family_name = '';
    personal_phone = '';
    email = '';
    company = '';
    work_title = '';
    work_phone = '';
    fax = '';
    street = '';
    city = '';
    state = '';
    postal_code = '';
    country = '';
    website_url = '';
    vcard_import_status = '';
    error_correction = 'M';
    module_style = 'square';
    output_format = 'png';
    digital_scale = 'standard';
    pdf_page_size = 'a4';
    pdf_orientation = 'portrait';
    pdf_margin_mm = 12;
    pdf_symbol_size_mm = 100;
    pdf_caption = '';
    foreground = '#000000';
    background = '#FFFFFF';
    transparent = false;
    border_type = 'quiet';
    border_width = 2;
    border_caption = '';
    logo_file = null;
    symbol_notice = '';
    if (logo_input) logo_input.value = '';
    if (vcard_input) vcard_input.value = '';
    field_errors = {};
    invalidate_preview();
    void refresh_preview();
  }

  onMount(() => {
    const saved = window.localStorage.getItem('qrcode-theme');
    const preferred = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    set_theme(saved === 'dark' || saved === 'light' ? saved : preferred);
    void refresh_preview();
  });

  onDestroy(() => {
    if (preview_timer) clearTimeout(preview_timer);
    preview_controller?.abort();
    clear_preview();
  });
</script>

<svelte:head>
  <title>{app_name}</title>
  <meta
    name="description"
    content="Create scanner-safe Standard and Micro QR codes for URLs, locations, text, WiFi networks, and digital business cards."
  />
</svelte:head>

<a class="skip-link" href="#generator-form">Skip to code settings</a>

<main>
  <header class="site-header">
    <div>
      <p class="eyebrow">Private · stateless · self-hosted</p>
      <h1>{app_name}</h1>
      <p class="lede">Create a scanner-safe code, preview it, and export exactly what you see.</p>
    </div>
    <div class="header-actions">
      <button
        aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
        aria-pressed={theme === 'dark'}
        class="secondary compact"
        type="button"
        on:click={toggle_theme}
      >
        <span aria-hidden="true">{theme === 'light' ? '☾' : '☀'}</span>
        {theme === 'light' ? 'Dark' : 'Light'} mode
      </button>
      <button class="secondary compact" type="button" on:click={reset}>New code</button>
    </div>
  </header>

  <div class="workspace">
    <form id="generator-form" class="panel controls-panel" on:submit|preventDefault>
      <fieldset>
        <legend>1. Content</legend>
        <label for="symbol-type">Code format</label>
        <select id="symbol-type" bind:value={symbol_type} on:change={change_symbol_type}>
          {#each Object.entries(symbol_names) as [value, name] (value)}
            <option {value}>{name}</option>
          {/each}
        </select>
        {#if symbol_type === 'micro'}
          <span class="help">
            Micro QR is intended for short content and uses a compact two-module quiet zone.
          </span>
        {:else if is_barcode}
          <span class="help">This format supports website URLs and plain text.</span>
        {/if}
        {#if symbol_notice}<span class="field-error" role="status">{symbol_notice}</span>{/if}
        <label for="payload-type">Content type</label>
        <select
          id="payload-type"
          aria-describedby={field_errors.payload_type ? 'payload-type-error' : undefined}
          aria-invalid={field_errors.payload_type ? 'true' : undefined}
          bind:value={payload_type}
          on:change={schedule_preview}
        >
          <option value="url">Website URL</option>
          <option disabled={is_barcode} value="geo">Location</option>
          <option value="text">Plain text</option>
          <option disabled={symbol_type !== 'qr'} value="wifi">WiFi hotspot</option>
          <option disabled={symbol_type !== 'qr'} value="vcard">Digital business card</option>
        </select>
        {#if field_errors.payload_type}<span id="payload-type-error" class="field-error"
            >{field_errors.payload_type}</span
          >{/if}

        {#if payload_type === 'url'}
          <label for="url">URL</label>
          <input
            id="url"
            aria-describedby={field_errors.url ? 'url-error' : 'url-help'}
            aria-invalid={field_errors.url ? 'true' : undefined}
            autocomplete="url"
            bind:value={url}
            inputmode="url"
            on:input={schedule_preview}
          />
          {#if field_errors.url}<span id="url-error" class="field-error">{field_errors.url}</span
            >{:else}<span id="url-help" class="help">HTTP and HTTPS links only.</span>{/if}
        {:else if payload_type === 'geo'}
          <div class="field-grid">
            <div>
              <label for="latitude">Latitude</label>
              <input
                id="latitude"
                aria-describedby={field_errors.latitude ? 'latitude-error' : undefined}
                aria-invalid={field_errors.latitude ? 'true' : undefined}
                bind:value={latitude}
                inputmode="decimal"
                on:input={schedule_preview}
                on:blur={round_latitude}
                placeholder="40.7128"
              />
              {#if field_errors.latitude}<span id="latitude-error" class="field-error"
                  >{field_errors.latitude}</span
                >{/if}
            </div>
            <div>
              <label for="longitude">Longitude</label>
              <input
                id="longitude"
                aria-describedby={field_errors.longitude ? 'longitude-error' : undefined}
                aria-invalid={field_errors.longitude ? 'true' : undefined}
                bind:value={longitude}
                inputmode="decimal"
                on:input={schedule_preview}
                on:blur={round_longitude}
                placeholder="-74.0060"
              />
              {#if field_errors.longitude}<span id="longitude-error" class="field-error"
                  >{field_errors.longitude}</span
                >{/if}
            </div>
          </div>
        {:else if payload_type === 'text'}
          <label for="plain-text">Text</label>
          <textarea
            id="plain-text"
            aria-describedby="text-count"
            aria-invalid={field_errors.text ? 'true' : undefined}
            bind:value={text}
            maxlength="1000"
            on:input={schedule_preview}
            rows="5"></textarea>
          <span id="text-count" class:field-error={field_errors.text} class="help"
            >{new TextEncoder().encode(text).length} of 1,000 UTF-8 bytes</span
          >
        {:else if payload_type === 'vcard'}
          <label for="vcard-file"
            >Import contact <span class="optional">Optional · .vcf</span></label
          >
          <input
            id="vcard-file"
            accept=".vcf,text/vcard,text/x-vcard"
            aria-describedby="vcard-file-help"
            bind:this={vcard_input}
            on:change={(event) => void import_vcard(event.currentTarget.files?.[0])}
            type="file"
          />
          <span id="vcard-file-help" class="help">
            Imports one UTF-8 vCard 3.0 or 4.0 file up to 64 KiB into the editable fields below.
          </span>
          {#if vcard_import_status}<span class="help" role="status">{vcard_import_status}</span
            >{/if}

          <div class="field-grid">
            <div>
              <label for="given-name">Given name</label>
              <input
                id="given-name"
                aria-describedby={field_errors.given_name ? 'given-name-error' : 'name-help'}
                aria-invalid={field_errors.given_name ? 'true' : undefined}
                autocomplete="given-name"
                bind:value={given_name}
                on:input={schedule_preview}
              />
              {#if field_errors.given_name}<span id="given-name-error" class="field-error"
                  >{field_errors.given_name}</span
                >{/if}
            </div>
            <div>
              <label for="family-name">Family name</label>
              <input
                id="family-name"
                aria-describedby={field_errors.family_name ? 'vcard-details-error' : 'name-help'}
                aria-invalid={field_errors.family_name ? 'true' : undefined}
                autocomplete="family-name"
                bind:value={family_name}
                on:input={schedule_preview}
              />
            </div>
          </div>
          <span id="name-help" class="help">Enter at least one name.</span>

          <div class="field-grid">
            <div>
              <label for="personal-phone">Mobile phone <span class="optional">Optional</span></label
              >
              <input
                id="personal-phone"
                aria-describedby={field_errors.personal_phone ? 'vcard-details-error' : undefined}
                aria-invalid={field_errors.personal_phone ? 'true' : undefined}
                autocomplete="tel"
                bind:value={personal_phone}
                on:input={schedule_preview}
                type="tel"
              />
            </div>
            <div>
              <label for="contact-email">Email <span class="optional">Optional</span></label>
              <input
                id="contact-email"
                aria-describedby={field_errors.email ? 'contact-email-error' : undefined}
                aria-invalid={field_errors.email ? 'true' : undefined}
                autocomplete="email"
                bind:value={email}
                on:input={schedule_preview}
                type="email"
              />
              {#if field_errors.email}<span id="contact-email-error" class="field-error"
                  >{field_errors.email}</span
                >{/if}
            </div>
          </div>

          <div class="field-grid">
            <div>
              <label for="company">Company <span class="optional">Optional</span></label><input
                id="company"
                aria-describedby={field_errors.company ? 'vcard-details-error' : undefined}
                aria-invalid={field_errors.company ? 'true' : undefined}
                autocomplete="organization"
                bind:value={company}
                on:input={schedule_preview}
              />
            </div>
            <div>
              <label for="work-title">Work title <span class="optional">Optional</span></label
              ><input
                id="work-title"
                aria-describedby={field_errors.work_title ? 'vcard-details-error' : undefined}
                aria-invalid={field_errors.work_title ? 'true' : undefined}
                autocomplete="organization-title"
                bind:value={work_title}
                on:input={schedule_preview}
              />
            </div>
            <div>
              <label for="work-phone">Work phone <span class="optional">Optional</span></label
              ><input
                id="work-phone"
                aria-describedby={field_errors.work_phone ? 'vcard-details-error' : undefined}
                aria-invalid={field_errors.work_phone ? 'true' : undefined}
                autocomplete="work tel"
                bind:value={work_phone}
                on:input={schedule_preview}
                type="tel"
              />
            </div>
            <div>
              <label for="fax">Work fax <span class="optional">Optional</span></label><input
                id="fax"
                aria-describedby={field_errors.fax ? 'vcard-details-error' : undefined}
                aria-invalid={field_errors.fax ? 'true' : undefined}
                bind:value={fax}
                on:input={schedule_preview}
                type="tel"
              />
            </div>
          </div>

          <label for="street">Work street address <span class="optional">Optional</span></label>
          <input
            id="street"
            aria-describedby={field_errors.street ? 'vcard-details-error' : undefined}
            aria-invalid={field_errors.street ? 'true' : undefined}
            autocomplete="street-address"
            bind:value={street}
            on:input={schedule_preview}
          />
          <div class="field-grid">
            <div>
              <label for="city">City</label><input
                id="city"
                aria-describedby={field_errors.city ? 'vcard-details-error' : undefined}
                aria-invalid={field_errors.city ? 'true' : undefined}
                autocomplete="address-level2"
                bind:value={city}
                on:input={schedule_preview}
              />
            </div>
            <div>
              <label for="state">State or region</label><input
                id="state"
                aria-describedby={field_errors.state ? 'vcard-details-error' : undefined}
                aria-invalid={field_errors.state ? 'true' : undefined}
                autocomplete="address-level1"
                bind:value={state}
                on:input={schedule_preview}
              />
            </div>
            <div>
              <label for="postal-code">Postal code</label><input
                id="postal-code"
                aria-describedby={field_errors.postal_code ? 'vcard-details-error' : undefined}
                aria-invalid={field_errors.postal_code ? 'true' : undefined}
                autocomplete="postal-code"
                bind:value={postal_code}
                on:input={schedule_preview}
              />
            </div>
            <div>
              <label for="country">Country</label><input
                id="country"
                aria-describedby={field_errors.country ? 'vcard-details-error' : undefined}
                aria-invalid={field_errors.country ? 'true' : undefined}
                autocomplete="country-name"
                bind:value={country}
                on:input={schedule_preview}
              />
            </div>
          </div>
          <label for="website-url">Website <span class="optional">Optional</span></label>
          <input
            id="website-url"
            aria-describedby={field_errors.website_url ? 'website-url-error' : undefined}
            aria-invalid={field_errors.website_url ? 'true' : undefined}
            autocomplete="url"
            bind:value={website_url}
            inputmode="url"
            on:input={schedule_preview}
          />
          {#if field_errors.website_url}<span id="website-url-error" class="field-error"
              >{field_errors.website_url}</span
            >{/if}
          {#if vcard_detail_error()}<span id="vcard-details-error" class="field-error"
              >{vcard_detail_error()}</span
            >{/if}
        {:else}
          <label for="security">Security</label>
          <select
            id="security"
            bind:value={security}
            on:change={() => {
              if (security === 'open') password = '';
              schedule_preview();
            }}
          >
            <option value="wpa">WPA/WPA2/WPA3 Personal</option>
            <option value="open">Open</option>
            <option value="wep">WEP</option>
          </select>
          <label for="ssid">Network name (SSID)</label>
          <input
            id="ssid"
            aria-describedby={field_errors.ssid ? 'ssid-error' : undefined}
            aria-invalid={field_errors.ssid ? 'true' : undefined}
            autocomplete="off"
            bind:value={ssid}
            on:input={schedule_preview}
          />
          {#if field_errors.ssid}<span id="ssid-error" class="field-error">{field_errors.ssid}</span
            >{/if}
          {#if security !== 'open'}
            <label for="wifi-password">Password</label>
            <input
              id="wifi-password"
              aria-describedby={field_errors.password ? 'password-error' : undefined}
              aria-invalid={field_errors.password ? 'true' : undefined}
              autocomplete="new-password"
              bind:value={password}
              on:input={schedule_preview}
              type="password"
            />
            {#if field_errors.password}<span id="password-error" class="field-error"
                >{field_errors.password}</span
              >{/if}
          {/if}
          <label class="checkbox" for="hidden-network">
            <input
              id="hidden-network"
              bind:checked={hidden}
              on:change={schedule_preview}
              type="checkbox"
            />
            Hidden network
          </label>
        {/if}
      </fieldset>

      <fieldset hidden={is_barcode} disabled={is_barcode}>
        <legend>2. Appearance</legend>
        <div class="field-grid">
          <div>
            <label for="error-correction">Error correction</label>
            <select
              id="error-correction"
              bind:value={error_correction}
              on:change={schedule_preview}
            >
              {#if symbol_type === 'micro'}
                <option value="auto">Auto — compact, strongest available</option>
                <option value="L">L — low</option>
                <option value="M">M — medium</option>
                <option value="Q">Q — quartile</option>
              {:else}
                <option value="L">L — low</option><option value="M">M — medium</option><option
                  value="Q">Q — quartile</option
                ><option value="H">H — high</option>
              {/if}
            </select>
          </div>
          <div>
            <label for="module-style">Module style</label>
            <select
              id="module-style"
              bind:value={module_style}
              disabled={symbol_type === 'micro'}
              on:change={() => {
                if (module_style === 'dot' && !['Q', 'H'].includes(error_correction))
                  error_correction = 'Q';
                schedule_preview();
              }}
            >
              <option value="square">Square</option><option value="dot">Dot</option>
            </select>
            {#if symbol_type === 'micro'}<span class="help"
                >Micro QR Codes require square modules.</span
              >{/if}
          </div>
        </div>
        <div class="field-grid">
          <div>
            <label for="foreground">Foreground color</label>
            <div class="color-field">
              <input
                id="foreground-picker"
                aria-label="Choose foreground color"
                bind:value={foreground}
                on:input={schedule_preview}
                type="color"
              /><input
                id="foreground"
                aria-label="Foreground color hex value"
                bind:value={foreground}
                on:input={schedule_preview}
                pattern="^#[0-9A-Fa-f]{6}$"
              />
            </div>
          </div>
          <div>
            <label for="background">Background color</label>
            <div class="color-field">
              <input
                id="background-picker"
                aria-label="Choose background color"
                bind:value={background}
                on:input={schedule_preview}
                type="color"
              /><input
                id="background"
                aria-label="Background color hex value"
                bind:value={background}
                on:input={schedule_preview}
                pattern="^#[0-9A-Fa-f]{6}$"
              />
            </div>
          </div>
        </div>
        <label
          class="checkbox"
          class:disabled={['jpg', 'pdf'].includes(output_format)}
          for="transparent"
        >
          <input
            id="transparent"
            bind:checked={transparent}
            disabled={['jpg', 'pdf'].includes(output_format)}
            on:change={schedule_preview}
            type="checkbox"
          />
          Transparent PNG/SVG background
        </label>
        <div class="field-grid">
          <div>
            <label for="border-type">Border</label><select
              id="border-type"
              bind:value={border_type}
              on:change={schedule_preview}
              ><option value="quiet">Quiet zone only</option><option value="solid"
                >Solid frame</option
              ><option value="rounded">Rounded frame</option><option value="label"
                >Label frame</option
              ><option value="padding">Transparent padding</option></select
            >
          </div>
          <div>
            <label for="border-width">Border width</label><select
              id="border-width"
              bind:value={border_width}
              disabled={border_type === 'quiet'}
              on:change={schedule_preview}
              ><option value={1}>1 module</option><option value={2}>2 modules</option><option
                value={4}>4 modules</option
              ></select
            >
          </div>
        </div>
        {#if border_type === 'label'}<label for="border-caption">Border caption</label><input
            id="border-caption"
            bind:value={border_caption}
            maxlength="80"
            on:input={schedule_preview}
          />{/if}
        <label for="logo">Logo <span class="optional">Optional · PNG or JPEG</span></label>
        <input
          id="logo"
          accept="image/png,image/jpeg"
          aria-describedby="logo-help"
          bind:this={logo_input}
          disabled={symbol_type === 'micro'}
          on:change={(event) => {
            logo_file = event.currentTarget.files?.[0] ?? null;
            if (logo_file) {
              module_style = 'square';
              error_correction = 'H';
            }
            schedule_preview();
          }}
          type="file"
        />
        <span id="logo-help" class="help"
          >{symbol_type === 'micro'
            ? 'Logos are unavailable for Micro QR Codes.'
            : 'Up to 5 MiB. Adding a logo selects square modules and H correction.'}</span
        >
      </fieldset>

      <fieldset>
        <legend>{is_barcode ? '2' : '3'}. Export</legend>
        <label for="output-format">Download format</label>
        <select
          id="output-format"
          bind:value={output_format}
          on:change={() => {
            if (['jpg', 'pdf'].includes(output_format)) transparent = false;
            schedule_preview();
          }}
          ><option value="png">PNG</option><option value="jpg">JPG</option><option value="svg"
            >SVG</option
          ><option value="pdf">PDF</option></select
        >
        {#if output_format !== 'pdf'}
          <label for="digital-scale">Digital scale</label><select
            id="digital-scale"
            bind:value={digital_scale}
            on:change={schedule_preview}
            ><option value="compact">Compact — 8 px/module</option><option value="standard"
              >Standard — 12 px/module</option
            ><option value="large">Large — 24 px/module</option></select
          >
        {:else}
          <div class="field-grid">
            <div>
              <label for="page-size">Page size</label><select
                id="page-size"
                bind:value={pdf_page_size}
                on:change={schedule_preview}
                ><option value="a4">A4</option><option value="letter">US Letter</option></select
              >
            </div>
            <div>
              <label for="orientation">Orientation</label><select
                id="orientation"
                bind:value={pdf_orientation}
                on:change={schedule_preview}
                ><option value="portrait">Portrait</option><option value="landscape"
                  >Landscape</option
                ></select
              >
            </div>
            <div>
              <label for="margin">Margin</label><select
                id="margin"
                bind:value={pdf_margin_mm}
                on:change={schedule_preview}
                ><option value={12}>12 mm</option><option value={20}>20 mm</option><option
                  value={25}>25 mm</option
                ></select
              >
            </div>
            <div>
              <label for="symbol-size">
                {is_barcode ? 'Longest symbol side' : 'QR symbol size'}
              </label><select
                id="symbol-size"
                bind:value={pdf_symbol_size_mm}
                on:change={schedule_preview}
                ><option value={50}>50 mm</option><option value={75}>75 mm</option><option
                  value={100}>100 mm</option
                ><option value={125}>125 mm</option><option value={150}>150 mm</option></select
              >
            </div>
          </div>
          <label for="pdf-caption">PDF page caption <span class="optional">Optional</span></label
          ><input
            id="pdf-caption"
            bind:value={pdf_caption}
            maxlength="120"
            on:input={schedule_preview}
          />
        {/if}
      </fieldset>
    </form>

    <aside aria-labelledby="preview-heading" class="panel preview-panel">
      <div class="preview-header">
        <div>
          <p class="step">Live result</p>
          <h2 id="preview-heading">Preview</h2>
        </div>
        <span class="privacy-badge">Not stored</span>
      </div>
      <div class="preview-stage" aria-busy={pending}>
        {#if pending}<div class="loading" role="status">
            <span class="spinner" aria-hidden="true"></span><span>Updating preview…</span>
          </div>
        {:else if issue}<div bind:this={status_element} class="issue" role="alert" tabindex="-1">
            <strong>Preview unavailable</strong><span>{issue}</span>
          </div>
        {:else if preview_url}<img
            alt={symbol_type === 'qr'
              ? 'Generated QR code preview'
              : symbol_type === 'micro'
                ? 'Generated Micro QR code preview'
                : `Generated ${symbol_names[symbol_type]} preview`}
            src={preview_url}
          />
        {:else}<p class="empty-state">Enter valid content to see your code.</p>{/if}
      </div>
      <p class="preview-note">The downloaded file uses this exact validated preview state.</p>
      <button
        aria-describedby="download-help"
        disabled={!render_token || pending || download_pending}
        type="button"
        on:click={download}
        >{download_pending
          ? 'Preparing download…'
          : `Download ${output_format.toUpperCase()}`}</button
      >
      <span id="download-help" class="visually-hidden"
        >Available when the current settings have a valid preview.</span
      >
    </aside>
  </div>
</main>
