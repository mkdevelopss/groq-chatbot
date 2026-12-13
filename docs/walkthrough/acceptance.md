# Groq Chat · Pilot checklist

**Reviewer** — Team lead

Edit a suggested prompt before sending. Search history by title, press Enter on a single match and use Escape to clear the search.

## Walk through the product

1. **Select a thread** — Find a conversation by title or start from an editable prompt.
2. **Stream a response** — The backend forwards model output incrementally. The browser displays each arriving update.
3. **Keep a transcript** — After the response stops, save the visible conversation as a text file.

## Acceptance check

- [ ] Download the displayed conversation locally as a transcript. Empty and actively streaming conversations cannot be exported.
- [ ] Repeat at phone width, then using the keyboard. Test both empty inputs and a valid example.
- [ ] Compare the original data with the final state. Record discrepancies before sign-off.

**Measure** — Time to retrieve a conversation and preserve an answer.

**Boundary** — Use non-sensitive text. Inspect transcripts before sharing.

Search runs on the loaded conversation titles. Message generation requires the configured Groq provider.
