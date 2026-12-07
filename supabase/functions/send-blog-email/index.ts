// Retire the old bulk mail endpoint. Zoho Mail is reserved for individual messages.
Deno.serve(() => Response.json({error:"Newsletter sending is paused."},{status:410}));
