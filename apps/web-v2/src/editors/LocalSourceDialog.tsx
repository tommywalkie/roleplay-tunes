import { DESCRIPTION_MAX, type AdminLocalSource, type Me } from '@dnd/shared';
import { ArrowUp, ChevronRight, Folder, FolderOpen } from 'lucide-react';
import { useState } from 'react';
import { ApiError } from '../api/client';
import { useDeleteLocalSource, useFolder, useSaveLocalSource } from '../api/downloaders';
import { Dialog } from '../components/Dialog';
import type { IllustrationDraft } from '../components/Illustration';
import { IllustrationField, illustrationChanges } from '../components/IllustrationField';
import { useToast } from '../components/Toasts';
import { Button, ErrorNote, Field, Icon, Select, Spinner, TextInput } from '../components/ui';
import { useI18n } from '../i18n';
import { EditorFooter } from './EditorFooter';
import { TextArea } from './Sharing';

/**
 * Adds a folder of the server as a source in Discover, or edits one: its name, description
 * and icon or image. The folder itself is picked by browsing the server (inside the container,
 * under Docker), and never changes afterwards.
 */
export function LocalSourceDialog({
  source,
  me,
  onClose,
}: {
  /** The folder to edit; absent to add one. */
  source?: AdminLocalSource;
  me: Me;
  onClose: () => void;
}) {
  const { t, errorText } = useI18n();
  const toast = useToast();
  const save = useSaveLocalSource();
  const remove = useDeleteLocalSource();
  const [name, setName] = useState(source?.name ?? '');
  const [description, setDescription] = useState(source?.description ?? '');
  const [agentDescription, setAgentDescription] = useState(source?.agentDescription ?? '');
  const [illustration, setIllustration] = useState<IllustrationDraft>(
    source?.illustration ?? { type: 'none' },
  );
  const [path, setPath] = useState(source?.path ?? '');
  const [picking, setPicking] = useState(false);
  const error = save.error ?? remove.error;
  const fields = error instanceof ApiError ? error.fields : undefined;

  const submit = () => {
    const { illustration: illustrationInput, image } = illustrationChanges(
      illustration,
      source?.illustration ?? { type: 'none' },
    );
    const details = {
      name: name.trim(),
      description,
      agentDescription,
      ...(illustrationInput ? { illustration: illustrationInput } : {}),
    };
    save.mutate(
      source ? { id: source.id, body: details, image } : { body: { ...details, path }, image },
      {
        onSuccess: (saved) => {
          toast(
            t(source ? 'admin.local.savedToast' : 'admin.local.addedToast', { name: saved.name }),
            'success',
          );
          onClose();
        },
      },
    );
  };

  return (
    <>
      <Dialog
        title={t(source ? 'admin.local.edit' : 'admin.local.add')}
        onClose={onClose}
        onSubmit={submit}
        footer={
          <EditorFooter
            onCancel={onClose}
            onDelete={
              source &&
              (() =>
                remove.mutate(source.id, {
                  onSuccess: () => {
                    toast(t('admin.local.removedToast', { name: source.name }), 'success');
                    onClose();
                  },
                }))
            }
            deleteLabel={t('admin.local.remove')}
            confirmText={t('admin.local.confirmRemove')}
            saving={save.isPending}
            deleting={remove.isPending}
            canSave={name.trim().length > 0 && path.length > 0}
          />
        }
      >
        {error && <ErrorNote>{errorText(error)}</ErrorNote>}

        <Field label={t('admin.local.folder')} hint={t(source ? 'admin.local.folderFixed' : 'admin.local.folderHint')} error={fields?.path}>
          {(id) => (
            <div className="flex items-center gap-2">
              <TextInput
                id={id}
                value={path}
                readOnly
                placeholder={t('admin.local.noFolder')}
                className="min-w-0 flex-1 font-mono text-[13px]"
              />
              {!source && (
                <Button icon={FolderOpen} onClick={() => setPicking(true)} className="shrink-0">
                  {t('admin.local.browse')}
                </Button>
              )}
            </div>
          )}
        </Field>

        <Field label={t('common.name')} error={fields?.name}>
          {(id) => (
            <TextInput id={id} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>

        <TextArea
          label={t('common.description')}
          value={description}
          onChange={setDescription}
          maxLength={DESCRIPTION_MAX}
          hint={t('admin.local.descriptionHint')}
          error={fields?.description}
        />

        <TextArea
          label={t('common.agentDescription')}
          value={agentDescription}
          onChange={setAgentDescription}
          maxLength={DESCRIPTION_MAX}
          hint={t('admin.local.agentDescriptionHint')}
          error={fields?.agentDescription}
        />

        <IllustrationField
          value={illustration}
          onChange={setIllustration}
          fallback={FolderOpen}
          maxImageBytes={me.limits.imageFileBytes}
        />
      </Dialog>

      {picking && (
        <FolderPickerDialog
          initial={path || null}
          onClose={() => setPicking(false)}
          onPick={(picked) => {
            setPath(picked);
            // The folder's own name is a fair first name for the source.
            if (!name.trim()) setName(picked.split(/[\\/]/).filter(Boolean).pop() ?? '');
            setPicking(false);
          }}
        />
      )}
    </>
  );
}

/**
 * Browses the server's folders, from the top of its file system: open a folder, go up, and
 * use the one that is open. Each shows how many audio files it holds directly.
 */
export function FolderPickerDialog({
  initial,
  onPick,
  onClose,
}: {
  initial: string | null;
  onPick: (path: string) => void;
  onClose: () => void;
}) {
  const { t, tn, errorText } = useI18n();
  const [path, setPath] = useState<string | null>(initial);
  const folder = useFolder(path);
  const listing = folder.data;

  return (
    <Dialog
      title={t('admin.local.pickTitle')}
      onClose={onClose}
      fixedHeight
      footer={
        <>
          <Button variant="ghost" onClick={onClose} className="ml-auto">
            {t('common.cancel')}
          </Button>
          <Button variant="primary" disabled={!listing} onClick={() => listing && onPick(listing.path)}>
            {t('admin.local.useFolder')}
          </Button>
        </>
      }
    >
      <div className="flex items-center gap-2">
        <Button
          icon={ArrowUp}
          disabled={!listing?.parent}
          onClick={() => listing?.parent && setPath(listing.parent)}
          aria-label={t('admin.local.up')}
          title={t('admin.local.up')}
          className="shrink-0 px-3"
        />
        {listing && listing.roots.length > 1 && (
          // A Windows server has a top per drive.
          <span className="w-24 shrink-0">
            <Select
              aria-label={t('admin.local.drive')}
              value={listing.root}
              onChange={(e) => setPath(e.target.value)}
              className="font-mono text-[13px]"
            >
              {listing.roots.map((root) => (
                <option key={root} value={root}>
                  {root}
                </option>
              ))}
            </Select>
          </span>
        )}
        <span className="min-w-0 flex-1 truncate font-mono text-[13px] leading-5 text-ink" title={listing?.path}>
          {/* The drive list already shows the drive: only the rest of the path follows it. */}
          {listing
            ? listing.roots.length > 1
              ? listing.path.slice(listing.root.length)
              : listing.path
            : (path ?? '…')}
        </span>
      </div>
      {listing && (
        <p className="text-[13px] leading-5 text-ink-3">{tn('admin.local.audioHere', listing.audioFiles)}</p>
      )}
      {folder.error ? <ErrorNote>{errorText(folder.error)}</ErrorNote> : null}
      {folder.isLoading ? (
        <Spinner label={t('common.loading')} />
      ) : (
        listing && (
          <ul
            aria-label={t('admin.local.subfolders')}
            className="scroll-quiet flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto rounded-[12px] border border-line bg-deep p-1"
          >
            {listing.folders.length === 0 && (
              <li className="px-3 py-2 text-[13px] leading-5 text-ink-3">{t('admin.local.noSubfolders')}</li>
            )}
            {listing.folders.map((sub) => (
              <li key={sub.path}>
                <button
                  type="button"
                  onClick={() => setPath(sub.path)}
                  className="flex min-h-11 w-full items-center gap-3 rounded-[8px] px-3 text-left text-[14px] leading-5 text-ink transition-colors duration-150 hover:bg-raised"
                >
                  <Icon icon={Folder} className="text-ink-3" />
                  <span className="min-w-0 flex-1 truncate">{sub.name}</span>
                  <Icon icon={ChevronRight} className="text-ink-3" />
                </button>
              </li>
            ))}
          </ul>
        )
      )}
    </Dialog>
  );
}
