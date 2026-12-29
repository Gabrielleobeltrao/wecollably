# Manager inbox metadata and semantic search

Inbox analysis is private to one creator account. The Manager saves a versioned record for each analyzed inbound message in the `aiemailanalyses` collection. It stores the message and conversation IDs, a content hash, intent, a short summary, category suggestion, urgency, sentiment, entities, and model/version metadata. It does not store the raw email body in this collection.

## Voyage AI setup

Voyage is only used for semantic embeddings. Text search remains available without Voyage or Atlas Vector Search.

1. Create a Voyage AI API key with access to the embeddings API.
2. Add these backend environment variables:

   ```env
   VOYAGE_API_KEY=your_server_side_key
   VOYAGE_EMBEDDING_MODEL=voyage-4-lite
   VOYAGE_VECTOR_INDEX=ai_email_analysis_vector
   ```

3. In Atlas, create a Vector Search index on database collection `aiemailanalyses`, named exactly as `VOYAGE_VECTOR_INDEX`. Use the following definition for the default `voyage-4-lite` model:

   ```json
   {
     "fields": [
       {
         "type": "vector",
         "path": "embedding",
         "numDimensions": 1024,
         "similarity": "cosine"
       },
       {
         "type": "filter",
         "path": "userScope"
       }
     ]
   }
   ```

4. The backend detects the index and its dimensions automatically. Search and indexing use it when Atlas reports it queryable and compatible stored embeddings exist; no activation flag or restart is required. Until then, account-scoped text search remains available.
5. Active Creator accounts on Max have automatic inbox indexing enabled by default when the feature is first initialized. Admin and demo workspaces are excluded from all scheduled inbox readers, even if their plan is Max. The owner can pause automatic indexing or turn semantic search off in Manager settings. The conversational Manager is Max-only; manual Manager requests keep the existing Max access rule. Background indexing, scheduled categorization, and digests run only for active Creator Max accounts. Existing Plus AI buttons elsewhere in the product are separate and are not changed by this feature. Semantic embeddings are generated only when the Voyage key and compatible Atlas Vector Search index are available and the account's inbox embedding consent is enabled.

## Max automatic inbox preparation

Active Creator Max accounts automatically prepare their inbound inbox for Manager search. Admin/demo workspaces are never scanned in the background; any legacy automatic indexing, categorization, or digest preferences on those accounts are disabled by the worker. On first enable, the worker backfills the full inbound history in chronological insertion order, then continues with newly received messages. Each model request contains no more than eight messages. Each backend process caps work at 25 batches per five-minute tick and five batches per account per tick by default; these limits can be adjusted with `MAX_INBOX_AUTO_INDEX_BATCHES_PER_TICK` and `MAX_INBOX_AUTO_INDEX_BATCHES_PER_ACCOUNT_TICK`. Per-account leases prevent two processes from indexing the same account at once.

The account owner can pause automatic indexing in Manager settings. A downgrade or an expired/canceled Max plan pauses processing without deleting the index; a cancellation scheduled for period end remains active only through the paid-through date. Upgrading to Max resumes from the saved cursor unless the owner paused it. Turning off inbox reading deletes that account's saved metadata and embeddings. Existing metadata is reused instead of analyzing the same message again. New inbound messages continue after the saved cursor. The worker does not create categories, change conversations, send messages, or alter email.

Background Max indexing is part of the platform's Max AI operating cost and does not deduct the creator's monthly AI credits. Interactive Manager operations use their existing AI-credit rules. Plus AI buttons outside the Manager remain available under their existing plan rules. The app sends only a bounded excerpt (up to 650 characters) of an inbound message to the configured OpenAI model for metadata. It does not save raw bodies in the analysis collection or execution log. When semantic indexing is enabled and configured, only compact derived metadata (intent, summary, requested action, and named entities) is sent to Voyage. Voyage usage is separate from OpenAI usage and follows the connected Voyage account's pricing and free-tier balance.

Every saved analysis and vector filter is scoped to the owning creator. If Voyage or Atlas Vector Search is unavailable, metadata indexing still proceeds and Manager search can use account-scoped text search; pending vectors are filled in later batches once semantic search is ready.

The Manager chat and all manual Manager workflows that read inbox content require an active Max entitlement. Automatic indexing scans the entire inbound history and keeps up with new inbound messages in batches of eight only for active Creator Max accounts. If the owner pauses automatic indexing, they can still request a bounded manual batch while Max remains active. After Max expires or the paid-through period of a canceled subscription ends, the background worker stops reading messages and the Manager APIs reject further access. Every database read and Vector Search operation is filtered to the signed-in account. Without a ready Atlas Vector Search index, Manager uses account-scoped text search.

Turning off semantic inbox search deletes the saved embeddings while retaining the structured metadata. Turning off inbox reading deletes that account's saved metadata and embeddings.

## Official setup references

- [Voyage AI text embeddings](https://docs.voyageai.com/docs/embeddings)
- [Voyage AI embeddings API](https://docs.voyageai.com/reference/embeddings-api)
- [MongoDB Vector Search index fields](https://www.mongodb.com/docs/vector-search/indexes/vector-search-type/)
- [MongoDB Vector Search overview](https://www.mongodb.com/docs/atlas/atlas-vector-search/vector-search-overview/)
