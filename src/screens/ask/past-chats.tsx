import { useEffect, useState } from "react";
import { Banner, Button, Card, Dialog, EmptyState, PageHeader, Row } from "../../components/ui";
import { count, describeDay, parseSavedDate } from "../../lib/dates";
import { deleteChat, listChats, type ChatSummary } from "../../services/chats";

interface PastChatsProps {
  onOpen: (chatId: string) => Promise<void>;
  onDeleted: (chatId: string) => void;
  onNewChat: () => void;
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function PastChats({ onOpen, onDeleted, onNewChat }: PastChatsProps) {
  const [chats, setChats] = useState<ChatSummary[]>();
  const [deleting, setDeleting] = useState<ChatSummary>();
  const [problem, setProblem] = useState<string>();

  async function attempt(title: string, task: () => Promise<void>) {
    setProblem(undefined);
    try {
      await task();
    } catch (err) {
      console.error(`${title}:`, err);
      setProblem(title);
    }
  }

  const load = () => attempt("Kendall couldn't load your chats", async () => setChats(await listChats()));

  useEffect(() => void load(), []);

  function remove(chat: ChatSummary) {
    setDeleting(undefined);
    attempt("Kendall couldn't delete that chat", async () => {
      await deleteChat(chat.id);
      onDeleted(chat.id);
      await load();
    });
  }

  return (
    <>
      <PageHeader title="Past chats" detail="Open one to keep going.">
        <Button variant="primary" onClick={onNewChat}>
          New chat
        </Button>
      </PageHeader>
      {problem && <Banner title={problem} detail="Try again. If it keeps happening, restart Kendall." />}
      {chats && chats.length > 0 && (
        <Card>
          {chats.map((chat) => (
            <Row
              key={chat.id}
              icon="file"
              name={chat.title}
              detail={`${capitalize(describeDay(parseSavedDate(chat.lastUsed)))}, ${count(chat.questions, "question")}`}
            >
              <Button
                aria-label={`Open ${chat.title}`}
                onClick={() => attempt("Kendall couldn't open that chat", () => onOpen(chat.id))}
              >
                Open
              </Button>
              <Button aria-label={`Delete ${chat.title}`} onClick={() => setDeleting(chat)}>
                Delete
              </Button>
            </Row>
          ))}
        </Card>
      )}
      {chats?.length === 0 && (
        <EmptyState icon="chat" title="No past chats" detail="The questions you ask are saved here." />
      )}
      {deleting && (
        <Dialog
          title="Delete this chat?"
          detail={`“${deleting.title}” will be deleted for good. Your files stay as they are.`}
          onClose={() => setDeleting(undefined)}
          action={
            <Button variant="danger" onClick={() => remove(deleting)}>
              Delete
            </Button>
          }
        />
      )}
    </>
  );
}
