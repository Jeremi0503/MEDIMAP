import { ProductTools } from './review-tools'
import { useSearchParams } from 'react-router'
import { useState } from 'react'
import { Action, Listing, Filters } from './controls'
import { usePrivate } from '@/features/workspace/api'
const fields = [
  'generic_name',
  'brand_name',
  'strength',
  'dosage_form',
  'active_ingredients',
  'classification',
  'manufacturer',
  'regulatory_reference',
] as const
type Product = Record<(typeof fields)[number], string | null> & {
  id: string
  listed: boolean
  approval: string
  revision: number
  aliases: string[]
  archived_at: string | null
  recalled_at: string | null
}
function Fields({ p }: { p?: Product }) {
  return (
    <>
      {fields.map((k) => (
        <label key={k}>
          {k.replaceAll('_', ' ')}
          <input
            name={k}
            defaultValue={p?.[k] ?? ''}
            required={
              !['brand_name', 'manufacturer', 'regulatory_reference'].includes(
                k,
              )
            }
          />
        </label>
      ))}
    </>
  )
}
function payload(f: FormData) {
  return Object.fromEntries(
    fields.map((k) => [k, String(f.get(k) ?? '').trim() || null]),
  )
}
export function Catalog({ demo }: { demo: boolean }) {
  const [initial] = useSearchParams()
  const [id, set] = useState(''),
    [q, filter] = useState(
      initial.get('approval') === 'approved' ? 'approval=approved' : '',
    )
  if (id)
    return (
      <>
        <button onClick={() => set('')}>Back to catalog</button>
        {id === 'new' ? (
          <Action
            method="POST"
            path={'admin/products?demo=' + demo}
            label="Create draft product"
            body={payload}
            done={() => set('')}
          >
            <Fields />
          </Action>
        ) : (
          <Editor id={id} />
        )}
      </>
    )
  return (
    <>
      <button onClick={() => set('new')}>New product</button>
      <Filters
        initial={initial}
        choices={{ approval: ['draft', 'approved', 'suspended'] }}
        fields={['q', 'approval', 'classification']}
        set={filter}
      />
      <Listing<Product>
        url={'admin/products?demo=' + demo + '&' + q}
        render={(p) => (
          <>
            <h2>
              {p.generic_name} · {p.strength} · {p.dosage_form}
            </h2>
            <p>
              {p.recalled_at
                ? 'Recalled'
                : p.archived_at
                  ? 'Archived'
                  : p.approval}{' '}
              · {p.listed ? 'Publicly listed' : 'Unlisted'}
            </p>
            <button onClick={() => set(p.id)}>Manage product</button>
          </>
        )}
      />
    </>
  )
}
function Editor({ id }: { id: string }) {
  const url = 'admin/products/' + id,
    data = usePrivate<Product>(url),
    p = data.data
  if (data.error || !p)
    return <p>{data.error?.message ?? 'Loading product…'}</p>
  return (
    <article key={p.revision} className="surface">
      <h2>{p.generic_name}</h2>
      <p>
        {p.approval} · {p.listed ? 'Listed' : 'Unlisted'}
      </p>
      <ProductTools
        path={url}
        archived={!!p.archived_at}
        recalled={!!p.recalled_at}
        revision={p.revision}
      />
      {p.recalled_at ? null : p.archived_at ? (
        <p>Archived</p>
      ) : (
        <>
          <details>
            <summary>Edit catalog fields</summary>
            <Action
              path={url}
              label="Save edits as draft"
              body={(f) => ({ ...payload(f), expected_revision: p.revision })}
            >
              <Fields p={p} />
            </Action>
          </details>
          <details>
            <summary>Search aliases</summary>
            <Action
              path={url + '/aliases'}
              method="PUT"
              label="Save aliases as draft"
              body={(f) => ({
                expected_revision: p.revision,
                aliases: String(f.get('aliases'))
                  .split('\n')
                  .map((a) => a.trim())
                  .filter(Boolean),
              })}
            >
              <label>
                Aliases (one per line)
                <textarea name="aliases" defaultValue={p.aliases.join('\n')} />
              </label>
            </Action>
          </details>
          <Action
            path={url + '/approval'}
            label="Approve product"
            body={(f) => ({
              reason: f.get('reason'),
              listed: f.has('listed'),
              verified_optional_fields: f.has('verified'),
              expected_revision: p.revision,
            })}
          >
            <label>
              Review reason
              <input name="reason" required maxLength={500} />
            </label>
            <label>
              <input type="checkbox" name="listed" defaultChecked={p.listed} />{' '}
              Eligible for public listing
            </label>
            {(p.manufacturer || p.regulatory_reference) && (
              <label>
                <input type="checkbox" required name="verified" /> Verified
                manufacturer and regulatory reference
              </label>
            )}
          </Action>
          <details>
            <summary>Archive product</summary>
            <Action
              path={url + '/archive'}
              method="POST"
              label="Archive product"
              body={(f) => ({
                reason: f.get('reason'),
                expected_revision: p.revision,
              })}
            >
              <label>
                Archive reason
                <input name="reason" required maxLength={500} />
              </label>
            </Action>
          </details>
        </>
      )}
    </article>
  )
}
