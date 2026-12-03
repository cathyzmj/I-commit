import AuthenticationServices

/// Sign in with Apple for the web app, on iPhone and Mac. The page sends the SHA-256 of a nonce it
/// made ({ type: 'apple-signin', nonce }); this asks Apple with it and hands back Apple's identity
/// token and, the first time only, the person's name. The page then has the server check the token
/// (/api/login/apple). Needs the "Sign in with Apple" capability (com.apple.developer.applesignin).
final class AppleSignIn: NSObject, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    typealias Reply = ([String: String]) -> Void
    private let anchor: @MainActor () -> ASPresentationAnchor?
    private var reply: Reply?
    private var controller: ASAuthorizationController?

    init(anchor: @escaping @MainActor () -> ASPresentationAnchor?) {
        self.anchor = anchor
    }

    @MainActor
    func start(nonce: String, reply: @escaping Reply) {
        self.reply?(["error": "canceled"]) // a second tap replaces the first request
        self.reply = reply
        let request = ASAuthorizationAppleIDProvider().createRequest()
        request.requestedScopes = [.fullName, .email]
        request.nonce = nonce
        let controller = ASAuthorizationController(authorizationRequests: [request])
        controller.delegate = self
        controller.presentationContextProvider = self
        self.controller = controller
        controller.performRequests()
    }

    private func finish(_ result: [String: String]) {
        let reply = self.reply
        self.reply = nil
        controller = nil
        reply?(result)
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        MainActor.assumeIsolated { anchor() } ?? ASPresentationAnchor()
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let tokenData = credential.identityToken, let token = String(data: tokenData, encoding: .utf8) else {
            finish(["error": "Apple didn’t hand over a sign-in token. Try again."])
            return
        }
        let name = [credential.fullName?.givenName, credential.fullName?.familyName]
            .compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " ")
        finish(["identityToken": token, "name": name])
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        let code = (error as? ASAuthorizationError)?.code
        switch code {
        case .canceled?:
            finish(["error": "canceled"])
        case .unknown?:
            // What Apple answers when the app lacks the capability, or no Apple Account is signed in.
            finish(["error": "Sign in with Apple isn’t available. Check that you’re signed in to your Apple Account in Settings."])
        default:
            finish(["error": "Sign in with Apple didn’t work: \(error.localizedDescription)"])
        }
    }

    /// The reply as a line of JavaScript for the page: nativeAppleResult({...}).
    static func script(_ result: [String: String]) -> String {
        let data = (try? JSONSerialization.data(withJSONObject: result)) ?? Data("{}".utf8)
        let json = String(data: data, encoding: .utf8) ?? "{}"
        return "typeof nativeAppleResult === 'function' && nativeAppleResult(\(json))"
    }
}
