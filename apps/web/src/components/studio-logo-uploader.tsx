'use client'

import { ALLOWED_LOGO_MIME_TYPES, MAX_LOGO_BYTES } from '@hex/core/logo'
import { Loader2, Trash2, Upload } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { type ChangeEvent, useRef, useState } from 'react'
import { StudioLogoMark } from './studio-logo-mark'

interface StudioLogoUploaderProps {
  initialLogo: string | null
  workspaceName: string
  canEdit: boolean
}

function getInitial(value: string): string {
  return value.trim().charAt(0).toUpperCase() || 'H'
}

export function StudioLogoUploader({
  initialLogo,
  workspaceName,
  canEdit,
}: StudioLogoUploaderProps) {
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [logo, setLogo] = useState<string | null>(initialLogo)
  const [busy, setBusy] = useState<'upload' | 'remove' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !canEdit) return

    setError(null)
    setNotice(null)

    if (
      file.type &&
      !(ALLOWED_LOGO_MIME_TYPES as readonly string[]).includes(file.type.toLowerCase())
    ) {
      setError('Logo must be a PNG, JPEG, or WebP image (SVG is not supported).')
      return
    }
    if (file.size === 0) {
      setError('Logo file is empty.')
      return
    }
    if (file.size > MAX_LOGO_BYTES) {
      setError('Logo image must be 2 MB or smaller.')
      return
    }

    const form = new FormData()
    form.set('file', file)

    setBusy('upload')
    try {
      const res = await fetch('/api/v1/workspace/logo', {
        method: 'POST',
        body: form,
      })
      const body = (await res.json().catch(() => null)) as {
        logo?: string | null
        error?: { message?: string }
      } | null
      if (!res.ok || !body?.logo) {
        setError(body?.error?.message ?? 'Could not upload studio logo.')
        return
      }
      setLogo(body.logo)
      setNotice('Studio logo updated.')
      router.refresh()
    } catch {
      setError('Failed to upload studio logo. Please try again.')
    } finally {
      setBusy(null)
    }
  }

  async function handleRemove() {
    if (!canEdit || !logo) return
    setError(null)
    setNotice(null)
    setBusy('remove')
    try {
      const res = await fetch('/api/v1/workspace/logo', { method: 'DELETE' })
      const body = (await res.json().catch(() => null)) as {
        error?: { message?: string }
      } | null
      if (!res.ok) {
        setError(body?.error?.message ?? 'Could not remove studio logo.')
        return
      }
      setLogo(null)
      setNotice('Studio logo removed.')
      router.refresh()
    } catch {
      setError('Failed to remove studio logo. Please try again.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="max-w-2xl space-y-4 rounded-xl border border-surface-highest bg-surface-lowest p-6 sm:p-7">
      <div className="space-y-1">
        <h2 className="font-headline text-[16px] font-bold text-on-surface">Studio logo</h2>
        <p className="text-xs text-on-surface-variant">
          Shown on your client portal, invoices, PDF exports, and workspace header. PNG, JPEG, or
          WebP up to 2 MB.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <div className="flex h-16 min-w-16 items-center justify-center rounded-lg border border-surface-highest bg-surface-low px-3">
          <StudioLogoMark
            logo={logo}
            name={workspaceName}
            size="lg"
            fallback={
              <span
                aria-hidden="true"
                className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-sm font-bold text-on-primary"
              >
                {getInitial(workspaceName)}
              </span>
            }
          />
        </div>

        {canEdit ? (
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              ref={inputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleFileChange}
              className="hidden"
              aria-label="Upload studio logo"
            />
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-on-primary transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {busy === 'upload' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {busy === 'upload' ? 'Uploading...' : logo ? 'Replace logo' : 'Upload logo'}
            </button>
            {logo ? (
              <button
                type="button"
                disabled={busy !== null}
                onClick={handleRemove}
                className="inline-flex items-center gap-1.5 rounded-lg border border-surface-highest bg-surface-lowest px-3.5 py-2 text-xs font-semibold text-on-surface-variant transition-colors hover:bg-surface hover:text-danger disabled:opacity-50"
              >
                {busy === 'remove' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {busy === 'remove' ? 'Removing...' : 'Remove'}
              </button>
            ) : null}
          </div>
        ) : (
          <p className="text-xs font-medium text-on-surface-variant">
            Only workspace owners or admins can update the studio logo.
          </p>
        )}
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-danger/20 bg-danger-container px-3.5 py-2 text-xs font-medium text-on-danger-container"
        >
          {error}
        </p>
      ) : null}

      {notice ? (
        <output className="block rounded-lg border border-success/20 bg-success-container px-3.5 py-2 text-xs font-medium text-on-success-container">
          {notice}
        </output>
      ) : null}
    </section>
  )
}
