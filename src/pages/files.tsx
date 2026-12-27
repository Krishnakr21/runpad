import { useEffect, useState } from 'react';
import { api, padUrl, useMe, type FileEntry } from '../api.ts';
import { LANGUAGES, isLanguage } from '../languages.ts';
import { Nav, copyLink, createFile, useToast } from '../ui.tsx';

const formatDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function FilesPage() {
  const me = useMe();
  const [files, setFiles] = useState<FileEntry[] | null>(null);
  const [problem, setProblem] = useState('');
  const { toast, show } = useToast();

  useEffect(() => {
    if (!me) return;
    if (!me.email) return location.replace('/login?next=/files');
    api.files().then(setFiles, (error: Error) => setProblem(error.message));
  }, [me]);

  const remove = async (file: FileEntry) => {
    if (!confirm(`Delete “${file.name}”? It will stop working for everyone who has the link.`)) return;
    try {
      await api.remove(file.id);
      setFiles((all) => all && all.filter(({ id }) => id !== file.id));
      show(`Deleted “${file.name}”`);
    } catch (error) {
      show((error as Error).message);
    }
  };

  return (
    <>
      <Nav me={me} onError={show} />
      <main className="files">
        <h1>Your files</h1>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {!files && !problem && (
          <ul className="cards" aria-label="Loading your files">
            {[1, 2, 3].map((n) => <li key={n} className="loading" />)}
          </ul>
        )}
        {files?.length === 0 && (
          <div className="empty">
            <p>You have no files yet. Create one, or press Save in any pad to keep it here.</p>
            <button className="primary" onClick={() => createFile().catch((error: Error) => show(error.message))}>New file</button>
          </div>
        )}
        {files && files.length > 0 && (
          <ul className="cards">
            {files.map((file) => (
              <li key={file.id}>
                <h2><a href={`/p/${file.id}`}>{file.name}</a></h2>
                <p>
                  {isLanguage(file.language) ? LANGUAGES[file.language].label : file.language} ·{' '}
                  <time dateTime={file.createdAt}>{formatDate.format(new Date(file.createdAt))}</time>
                </p>
                <div className="actions">
                  <a className="button" href={`/p/${file.id}`}>Edit</a>
                  <button onClick={() => copyLink(padUrl(file.id), show)}>Share</button>
                  <button className="danger" onClick={() => remove(file)}>Delete</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>
      {toast}
    </>
  );
}
