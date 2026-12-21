"use server";

import { createClient, getUser } from "@/auth/server";
import { handleError } from "@/lib/utils";
import { indexNote } from "@/lib/rag/service";
import { enforceTokenBudget, recordTokens } from "@/lib/limits";

export const createNoteAction = async (noteId: string) => {
  try {
    const user = await getUser();
    if (!user) throw new Error("You must be logged in to create a note");

    const supabase = await createClient();
    const { error } = await supabase
      .from('notes')
      .insert({
        id: noteId,
        author_id: user.id,
        text: "",
      });

    if (error) throw error;

    return { errorMessage: null };
  } catch (error) {
    return handleError(error);
  }
};

export const updateNoteAction = async (noteId: string, text: string) => {
  try {
    const user = await getUser();
    if (!user) throw new Error("You must be logged in to update a note");

    const supabase = await createClient();
    const { error } = await supabase
      .from('notes')
      .update({ text })
      .eq('id', noteId)
      .eq('author_id', user.id);

    if (error) throw error;

    // Keep embeddings in sync with the note. Never fail the save if indexing fails
    // (e.g. provider outage); the note is re-indexed lazily on the next search/chat.
    try {
      await enforceTokenBudget(supabase);
      const { tokens } = await indexNote(supabase, user.id, noteId, text);
      await recordTokens(supabase, user.id, "embed", tokens);
    } catch (indexError) {
      console.warn("Note indexing failed:", indexError);
    }

    return { errorMessage: null };
  } catch (error) {
    return handleError(error);
  }
};

export const deleteNoteAction = async (noteId: string) => {
  try {
    const user = await getUser();
    if (!user) throw new Error("You must be logged in to delete a note");

    const supabase = await createClient();
    const { error } = await supabase
      .from('notes')
      .delete()
      .eq('id', noteId)
      .eq('author_id', user.id);

    if (error) throw error;

    return { errorMessage: null };
  } catch (error) {
    return handleError(error);
  }
};
