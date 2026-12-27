import { useMe } from '../api.ts';
import { LANGUAGES } from '../languages.ts';
import { Nav, useToast } from '../ui.tsx';

const labels = Object.values(LANGUAGES).map(({ label }) => label);

const FEATURES = [
  ['Edit together, live', 'Share the link and type at the same time. You see each other’s cursors, and no edit is lost, even if someone goes offline for a while.'],
  [`Run ${labels.length} languages`, `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}. Give the program input, and everyone in the pad sees the output.`],
  ['Keep your files', 'With an account, your pads stay in one list. Open, share or delete them there.'],
  ['Start in one click', 'No setup and no sign-up needed. Every new pad opens with a working example.'],
];

const QUESTIONS = [
  ['Do I need an account?', 'No. Anyone can open a pad, edit and run code. An account adds a list of your own files, so you don’t have to keep the links yourself.'],
  ['How does editing together work?', 'Everyone has a full copy of the pad, and RunPad merges the changes. That is why two people can type in the same line, or keep working offline, without overwriting each other.'],
  ['Who can see my code?', 'Anyone who has the link can read and edit the pad. The link is long and random, so it can’t be guessed, but don’t put passwords or keys in a pad.'],
  ['Where does my code run?', 'Python, JavaScript, TypeScript and PHP run inside your own browser, separated from the rest of the page. The other languages are sent to Compiler Explorer, a free public service at godbolt.org.'],
  ['Are there limits?', 'A program in the browser may run for 10 seconds, and other languages for about 20. A pad holds up to 20 people at once and 1 MB, including its history.'],
];

export function HomePage() {
  const me = useMe();
  const { toast, show } = useToast();
  return (
    <>
      <Nav me={me} onError={show} />
      <main className="home">
        <section className="hero">
          <h1>Write and run code together</h1>
          <p>Open a pad, send the link, and work on the same code at the same time. Run it right there in {labels.length} languages.</p>
          <p className="actions">
            <a className="button primary large" href="/new">Start coding</a>
            {me?.email && <a className="button large" href="/files">Your files</a>}
          </p>
          <img src="/screenshot.png" width="1280" height="760" alt="A pad with Python code on the left, and its input and output on the right" />
        </section>
        <section>
          <h2>What you can do</h2>
          <ul className="features">
            {FEATURES.map(([title, text]) => (
              <li key={title}>
                <h3>{title}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ul>
        </section>
        <section className="questions">
          <h2>Questions</h2>
          {QUESTIONS.map(([question, answer]) => (
            <details key={question} name="questions">
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
        </section>
      </main>
      <footer>© {new Date().getFullYear()} RunPad</footer>
      {toast}
    </>
  );
}
