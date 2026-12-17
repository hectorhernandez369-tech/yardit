import React from "react";
import {useMutation, useQueryClient} from "@tanstack/react-query";
import {useNavigate} from "react-router-dom";
import {base44} from "@/api/base44Client";
import {Button} from "@/components/ui/button";
import {toast} from "sonner";

export default function VendorInviteActions({notification, onClose}) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const eventId = notification.type === "vendor_event_invite" && notification.metadata?.event_id;
  const reply = useMutation({
    mutationFn: async action => {
      const result = await base44.functions.invoke("notifyVendorInvitation", {source:"reply", id:notification.id, action});
      if (!(result?.data ?? result)?.queued) throw new Error();
    },
    onSuccess: (_, action) => {
      client.invalidateQueries({queryKey:["notifications"]});
      if (eventId) client.invalidateQueries({queryKey:["eventVendorInvites", eventId]});
      toast.success(action === "accept" ? "Invitation accepted" : "Invitation declined");
    },
    onError: () => toast.error("Could not respond. Check that the invitation is still pending."),
  });
  const answered = notification.metadata?.invitation_answer || /^You (accepted|declined) /.test(notification.message || "");
  return <div className="flex flex-wrap gap-2" onClick={event => event.stopPropagation()}>
    {eventId && <Button size="sm" variant="outline" onClick={() => {
      onClose?.();
      navigate("/VendorEventDetail?id=" + encodeURIComponent(eventId));
    }}>View Event</Button>}
    {!answered && <>
      <Button size="sm" disabled={reply.isPending} onClick={() => reply.mutate("accept")}>Accept</Button>
      <Button size="sm" variant="outline" disabled={reply.isPending} onClick={() => reply.mutate("decline")}>Decline</Button>
    </>}
  </div>;
}
