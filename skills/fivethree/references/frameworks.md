# Framework & Headless Integration Patterns

## React + TypeScript

Import `fivethree` on the client, store a ref to `<fivethree-view>`, attach event listeners inside `useEffect`, and pass complex options via properties (`el.options` or live setters).

```tsx
import { useEffect, useRef } from 'react';
import 'fivethree';
import type { FivethreeView, Selection } from 'fivethree';

declare global {
  namespace JSX {
    interface IntrinsicElements {
      'fivethree-view': React.DetailedHTMLProps<
        React.HTMLAttributes<FivethreeView> & {
          src?: string;
          view?: 'circular' | 'linear' | 'sequence';
          theme?: 'auto' | 'light' | 'dark';
          preset?: 'full' | 'minimal';
        },
        FivethreeView
      >;
    }
  }
}

export function PlasmidViewer({
  data,
  file_name = 'construct.gb',
  on_select,
}: {
  data: string;
  file_name?: string;
  on_select?: (sel: Selection | null) => void;
}) {
  const ref = useRef<FivethreeView | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const handle_select = (e: Event) => {
      on_select?.((e as CustomEvent<Selection | null>).detail);
    };
    el.addEventListener('selection.end', handle_select);
    return () => el.removeEventListener('selection.end', handle_select);
  }, [on_select]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !data) return;
    el.load(data, { file_name }).catch(console.error);
  }, [data, file_name]);

  return <fivethree-view ref={ref} view="circular" style={{ height: '520px' }} />;
}
```

## Next.js (App Router — Client UI + Server Core)

Never import `fivethree` in a Server Component. Use `fivethree/core` on the server and dynamically import `fivethree` inside a `'use client'` component.

```tsx
// app/components/ClientViewer.tsx
'use client';

import { useEffect, useRef } from 'react';
import type { FivethreeView } from 'fivethree';

export function ClientViewer({ src }: { src: string }) {
  const ref = useRef<FivethreeView | null>(null);

  useEffect(() => {
    let active = true;
    import('fivethree').then(() => {
      if (active && ref.current) ref.current.load_url(src);
    });
    return () => {
      active = false;
    };
  }, [src]);

  return <fivethree-view ref={ref} view="linear" style={{ height: '480px' }} />;
}
```

```ts
// app/api/parse/route.ts (Server Route — DOM-free)
import { NextResponse } from 'next/server';
import { parse, detect_features, find_sites } from 'fivethree/core';

export async function POST(req: Request) {
  const text = await req.text();
  const { records } = await parse(text);
  const record = records[0];
  const sites = find_sites(record.seq, { circular: record.topology === 'circular' });
  const auto_features = detect_features(record);
  return NextResponse.json({
    name: record.name,
    length: record.seq.length,
    topology: record.topology,
    site_count: sites.length,
    auto_feature_count: auto_features.length,
  });
}
```

## Vue 3

Configure `isCustomElement: (tag) => tag === 'fivethree-view'` in Vite/Vue compiler options so Vue treats `<fivethree-view>` as a native custom element.

```vue
<script setup lang="ts">
import { onMounted, ref } from 'vue';
import 'fivethree';
import type { FivethreeView } from 'fivethree';

const props = defineProps<{ src: string }>();
const viewer = ref<FivethreeView | null>(null);

onMounted(() => {
  viewer.value?.addEventListener('feature.click', (e) => {
    console.log('Clicked:', (e as CustomEvent).detail.feature.name);
  });
});
</script>

<template>
  <fivethree-view ref="viewer" :src="props.src" view="circular" style="height: 480px" />
</template>
```

## Svelte

```svelte
<script lang="ts">
  import { onMount } from 'svelte';
  import type { FivethreeView } from 'fivethree';

  export let src: string;
  let el: FivethreeView;

  onMount(async () => {
    await import('fivethree');
    el.addEventListener('selection.end', (e) => {
      console.log((e as CustomEvent).detail);
    });
  });
</script>

<fivethree-view bind:this={el} {src} view="circular" style="height: 480px"></fivethree-view>
```

## Node.js headless pipeline (`fivethree/core`)

All coordinates in `fivethree/core` are **0-based half-open `[start, end)`**.

```js
import { readFile } from 'node:fs/promises';
import {
  parse,
  detect_features,
  find_sites,
  translate,
  protein_stats,
  write_genbank,
} from 'fivethree/core';

const buf = await readFile('pUC19.gb');
const { records } = await parse(buf, { file_name: 'pUC19.gb' });
const record = records[0];

const sites = find_sites(record.seq, { circular: record.topology === 'circular' });
const auto_features = detect_features(record, { mode: 'homology' });

console.log(
  `${record.name}: ${record.seq.length} bp, ${sites.length} restriction hits, ${auto_features.length} auto-features`,
);

// Example: translate a 0-based coding slice and compute molecular weight / pI
const peptide = translate(record.seq.slice(0, 300), { to_stop: true });
console.log(protein_stats(peptide));

// Serialize back to GenBank
const out_gb = write_genbank(record);
```
