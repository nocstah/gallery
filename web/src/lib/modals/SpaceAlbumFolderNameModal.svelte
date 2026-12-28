<script lang="ts">
  import { Field, FormModal, Input } from '@immich/ui';
  import { mdiFolderPlusOutline } from '@mdi/js';
  import { t } from 'svelte-i18n';

  type Props = {
    title: string;
    /** Pre-filled when renaming; empty when creating. */
    initialName?: string;
    /** Optional modal icon override (defaults to folder-plus). */
    icon?: string;
    onClose: (name?: string) => void;
  };

  const { title, initialName = '', icon = mdiFolderPlusOutline, onClose }: Props = $props();

  let value = $state(initialName);

  // Trim here as well as on the server: it keeps "  " from arriving as a submittable name,
  // and the server re-validates regardless.
  const onSubmit = () => {
    const name = value.trim();
    onClose(name || undefined);
  };
</script>

<FormModal {title} {icon} {onClose} {onSubmit} size="small" submitText={$t('save')}>
  <Field label={$t('space_album_folder_name_label')}>
    <Input bind:value />
  </Field>
</FormModal>
