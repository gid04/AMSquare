import { internalAction } from "./_generated/server";
import { v } from "convex/values";
import { Resend } from "resend";

// Names are typed by users; escape them before putting them in email HTML.
function escapeHtml(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

export const sendOTPEmail = internalAction({
    args: {
        email: v.string(),
        code: v.string(),
    },
    handler: async (ctx, args) => {
        // 1. Initialize Resend
        const resendApiKey = process.env.RESEND_API_KEY;

        if (!resendApiKey) {
            console.error("RESEND_API_KEY is not set on this Convex deployment, so the login code was not emailed.");
            // Codes are secrets: only print them where explicitly allowed (tests, local dev).
            if (process.env.AMSQUARE_LOG_CODES === "1") console.log(`[DEV MODE] OTP for ${args.email}: ${args.code}`);
            return { success: false, error: "Missing API Key" };
        }

        const resend = new Resend(resendApiKey);

        try {
            // 2. Send Email
            const { data, error } = await resend.emails.send({
                from: "AMSquare <test@amsquare.xyz>", // Verified domain
                to: args.email,
                subject: "Your AMSquare Verification Code",
                html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h1 style="color: #000;">AMSquare Verification</h1>
            <p>Your verification code is:</p>
            <div style="background: #f4f4f5; padding: 20px; border-radius: 12px; font-size: 24px; font-weight: bold; letter-spacing: 4px; text-align: center; margin: 20px 0;">
              ${args.code}
            </div>
            <p style="color: #666; font-size: 14px;">This code will expire in 10 minutes.</p>
          </div>
        `,
            });

            if (error) {
                console.error("Resend API Error:", error);
                return { success: false, error: error.message };
            }

            return { success: true, data };
        } catch (err: any) {
            console.error("Failed to send email:", err);
            return { success: false, error: err.message };
        }
    },
});

export const sendWelcomeEmail = internalAction({
    args: {
        email: v.string(),
        name: v.string(),
    },
    handler: async (ctx, args) => {
        const resendApiKey = process.env.RESEND_API_KEY;

        if (!resendApiKey) {
            console.log(`[DEV MODE] Welcome Email to ${args.email}`);
            return { success: false, error: "Missing API Key" };
        }

        const resend = new Resend(resendApiKey);

        try {
            const { data, error } = await resend.emails.send({
                from: "AMSquare <test@amsquare.xyz>",
                to: args.email,
                subject: "Welcome to AMSquare",
                html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h1 style="color: #000;">Welcome, ${escapeHtml(args.name)}!</h1>
            <p>We are thrilled to have you onboard.</p>
            <p>Get started by exploring your dashboard or setting up your first service.</p>
            <div style="margin: 20px 0;">
              <a href="https://amsquare.com" style="background: #000; color: #fff; padding: 12px 24px; text-decoration: none; border-radius: 6px;">Go to Dashboard</a>
            </div>
          </div>
        `,
            });

            if (error) {
                console.error("Resend API Error:", error);
                return { success: false, error: error.message };
            }

            return { success: true, data };
        } catch (err: any) {
            console.error("Failed to send email:", err);
            return { success: false, error: err.message };
        }
    },
});

// Sent when an AMSquare account made with "Sign up with Kontar" is deleted because its Kontar account was.
export const sendKontarDeletionEmail = internalAction({
    args: { email: v.string(), name: v.string() },
    handler: async (_ctx, args) => {
        const resendApiKey = process.env.RESEND_API_KEY;
        if (!resendApiKey) {
            console.log(`[DEV MODE] Kontar deletion email to ${args.email}`);
            return { success: false, error: "Missing API Key" };
        }
        const resend = new Resend(resendApiKey);
        try {
            const { error } = await resend.emails.send({
                from: "AMSquare <test@amsquare.xyz>",
                to: args.email,
                subject: "Your AMSquare account was deleted",
                html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <p>Hi ${escapeHtml(args.name)},</p>
            <p>You created your AMSquare account with your Kontar account. That Kontar account was deleted, so your AMSquare account and its data were deleted too.</p>
          </div>
        `,
            });
            if (error) {
                console.error("Resend API Error:", error);
                return { success: false, error: error.message };
            }
            return { success: true };
        } catch (err: any) {
            console.error("Failed to send email:", err);
            return { success: false, error: err.message };
        }
    },
});

// Where invitation links point. SITE_URL overrides it (for a staging site); never localhost in production.
export const DEFAULT_SITE_URL = "https://entreprise.amsquare.xyz";
export function inviteLink(token: string, siteUrl = process.env.SITE_URL): string {
    let base = (siteUrl || "").trim().replace(/\/+$/, "");
    if (!/^https?:\/\//.test(base)) base = DEFAULT_SITE_URL;
    return `${base}/?inviteToken=${encodeURIComponent(token)}`;
}

export const sendInvitationEmail = internalAction({
    args: {
        email: v.string(),
        inviterName: v.string(),
        token: v.string(),
        businessName: v.optional(v.string()),
        firstName: v.optional(v.string()),
        role: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const resendApiKey = process.env.RESEND_API_KEY;
        const inviteUrl = inviteLink(args.token);

        if (!resendApiKey) {
            console.error("RESEND_API_KEY is not set on this Convex deployment, so the invitation was not emailed.");
            if (process.env.AMSQUARE_LOG_CODES === "1") console.log(`[DEV MODE] Invite to ${args.email} from ${args.inviterName} Link: ${inviteUrl}`);
            return { success: false, error: "Missing API Key" };
        }

        const resend = new Resend(resendApiKey);
        const team = args.businessName ? escapeHtml(args.businessName) : "their team";
        const asRole = args.role ? ` as <strong>${escapeHtml(args.role)}</strong>` : "";
        const hello = args.firstName ? `Hi ${escapeHtml(args.firstName)},` : "Hi,";

        try {
            const { data, error } = await resend.emails.send({
                from: "AMSquare <test@amsquare.xyz>",
                to: args.email,
                subject: `${args.inviterName.replace(/[\r\n]/g, " ")} invited you to ${(args.businessName || "AMSquare").replace(/[\r\n]/g, " ")} on AMSquare`,
                html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
            <h1 style="color: #000; margin-bottom: 20px;">You've been invited!</h1>
            <p style="color: #444; font-size: 16px; line-height: 1.5;">${hello}</p>
            <p style="color: #444; font-size: 16px; line-height: 1.5;">
                <strong>${escapeHtml(args.inviterName)}</strong> has invited you to join <strong>${team}</strong> on AMSquare${asRole}.
                Your account is ready: open the link, choose a passcode, and you're in.
            </p>

            <div style="margin: 30px 0; text-align: center;">
              <a href="${inviteUrl}" style="background-color: #388849; color: #fff; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 16px; display: inline-block;">
                Accept Invitation
              </a>
            </div>

            <p style="color: #666; font-size: 14px; margin-top: 30px;">
                Or copy and paste this link into your browser: <br/>
                <a href="${inviteUrl}" style="color: #000; text-decoration: underline;">${inviteUrl}</a>
            </p>
            <p style="color: #999; font-size: 12px;">This link works once and expires in 14 days.</p>
          </div>
        `,
            });

            if (error) {
                console.error("Resend API Error:", error);
                return { success: false, error: error.message };
            }

            return { success: true, data };
        } catch (err: any) {
            console.error("Failed to send email:", err);
            return { success: false, error: err.message };
        }
    },
});
