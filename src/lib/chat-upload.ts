// Uploading a "Chat with us" file: chatFiles/{chatId}/{random id}
// (storage.rules), then the message stores its download link.
import {getDownloadURL, ref as storageRef, uploadBytes} from 'firebase/storage';
import {storage} from '@/lib/firebase';
import {fileOf, fileProblem, typeOf, type ChatFile} from '@/lib/chat-attach';

function fileId(): string {
  const a = new Uint8Array(15);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(36).padStart(2, '0'))
    .join('')
    .slice(0, 24);
}

/** Uploads a file to chatFiles/{chatId}/ and returns what the message stores. */
export async function uploadChatFile(chatId: string, file: File): Promise<ChatFile> {
  const bad = fileProblem(file);
  if (bad) throw new Error(bad);
  const type = typeOf(file.name, file.type);
  const r = storageRef(storage, `chatFiles/${chatId}/${fileId()}`);
  await uploadBytes(r, file, {contentType: type});
  const f = fileOf({url: await getDownloadURL(r), name: file.name, type, size: file.size});
  if (!f) throw new Error('The file was saved but its link is not valid.');
  return f;
}
