export type MailAttachment = {
  filename:    string
  content:     string  // base64-encoded
  contentType?: string // MIME, opcional
}

export type SendEmailInput = {
  from:         { address: string; name?: string }
  to:           string
  replyTo?:     string
  subject:      string
  html:         string
  text?:        string
  inReplyTo?:   string // SMTP Message-Id do anterior (threading)
  references?:  string // chain de Message-Ids
  headers?:     Record<string, string>
  tags?:        Record<string, string> // metadata pro provider (ex: conversationId)
  idempotencyKey?: string
  attachments?: MailAttachment[]
}

export type SendEmailResult = {
  providerMsgId: string          // id retornado pelo provider
  messageId:     string | null   // SMTP Message-Id (se exposto pelo provider)
}

export interface EmailProvider {
  name: string
  send(input: SendEmailInput): Promise<SendEmailResult>
}
