import React, { useState } from 'react';
import { useParams, useSearchParams, useNavigate, Link } from 'react-router-dom';
import { authAPI } from '../../services/api';
import Button from '../../components/common/Button';
import Input from '../../components/common/Input';
import toast from 'react-hot-toast';
import { Lock, KeyRound, CheckCircle2 } from 'lucide-react';

export const ActivatePage = () => {
  const { token: urlToken } = useParams();
  const [searchParams] = useSearchParams();
  const rawToken = urlToken || searchParams.get('token') || '';
  const [token, setToken] = useState(rawToken === 'demo' ? '' : rawToken);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const navigate = useNavigate();

  const handleActivate = async (e) => {
    e.preventDefault();
    if (!token) {
      toast.error('Activation token is required');
      return;
    }
    if (password.length < 8) {
      toast.error('Password must be at least 8 characters');
      return;
    }
    if (password !== confirmPassword) {
      toast.error('Passwords do not match');
      return;
    }

    setIsLoading(true);
    try {
      await authAPI.activate({ token, password });
      setIsSuccess(true);
      toast.success('Account activated successfully!');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to activate account. The link may have expired.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-screen flex items-center justify-center p-6 bg-[#F7FAF8] text-[#172B24]">
      <div className="w-full max-w-md bg-white border border-[#E5EBE7] rounded-2xl p-8 shadow-xl">
        <div className="text-center mb-6">
          <div className="w-12 h-12 rounded-xl bg-[#E2F2E8] border border-[#E5EBE7] flex items-center justify-center text-[#2F8052] mx-auto mb-3">
            <KeyRound className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-[#172B24]">Activate Your Account</h2>
          <p className="text-xs text-[#64756B] mt-1">
            Set your permanent password to activate your AWS SBGL-LGU portal account
          </p>
        </div>

        {isSuccess ? (
          <div className="text-center py-6">
            <CheckCircle2 className="w-12 h-12 text-[#2F8052] mx-auto mb-3" />
            <h3 className="text-base font-semibold text-[#172B24]">You're all set!</h3>
            <p className="text-xs text-[#64756B] mt-1 mb-6">
              Your account has been activated. You can now sign in with your email and new password.
            </p>
            <Button
              variant="primary"
              size="lg"
              className="w-full"
              onClick={() => navigate('/login')}
            >
              Go to Login
            </Button>
          </div>
        ) : (
          <form onSubmit={handleActivate} className="space-y-4">
            <Input
              label="Activation Token"
              placeholder="Paste the single-use token from your invitation"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              required
            />

            <Input
              label="Create Password"
              type="password"
              icon={Lock}
              placeholder="Minimum 8 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />

            <Input
              label="Confirm Password"
              type="password"
              icon={Lock}
              placeholder="Re-enter password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />

            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="w-full mt-2"
              isLoading={isLoading}
            >
              Activate Account
            </Button>

            <div className="text-center mt-4">
              <Link to="/login" className="text-xs text-[#64756B] hover:text-[#2F8052]">
                Already activated? Sign In
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

export const ForgotPasswordPage = () => {
  const [email, setEmail] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [devToken, setDevToken] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [isResetMode, setIsResetMode] = useState(false);

  const handleRequest = async (e) => {
    e.preventDefault();
    setIsLoading(true);
    try {
      const res = await authAPI.forgotPassword({ email });
      toast.success(res.data.message);
      if (res.data.dev_reset_token) {
        setDevToken(res.data.dev_reset_token);
        setIsResetMode(true);
      }
    } catch {
      toast.error('Failed to request reset link.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirm = async (e) => {
    e.preventDefault();
    setIsLoading(true);
    try {
      await authAPI.resetPassword({ token: devToken, new_password: newPassword });
      toast.success('Password reset successfully! Please sign in.');
      window.location.href = '/login';
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Reset failed.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-screen flex items-center justify-center p-6 bg-[#F7FAF8] text-[#172B24]">
      <div className="w-full max-w-md bg-white border border-[#E5EBE7] rounded-2xl p-8 shadow-xl">
        <h2 className="text-xl font-bold text-[#172B24] mb-2">Reset Password</h2>
        <p className="text-xs text-[#64756B] mb-6">
          {isResetMode ? 'Enter your new password below' : 'Enter your registered student email address'}
        </p>

        {!isResetMode ? (
          <form onSubmit={handleRequest} className="space-y-4">
            <Input
              label="Email Address"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="e.g. builder@awssbgl.lgu.edu.pk"
              required
            />
            <Button type="submit" variant="primary" className="w-full" isLoading={isLoading}>
              Send Reset Link
            </Button>
            <div className="text-center mt-3">
              <Link to="/login" className="text-xs text-[#64756B] hover:text-[#2F8052]">
                Back to Login
              </Link>
            </div>
          </form>
        ) : (
          <form onSubmit={handleConfirm} className="space-y-4">
            <Input
              label="New Password"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimum 8 characters"
              required
            />
            <Button type="submit" variant="primary" className="w-full" isLoading={isLoading}>
              Save New Password
            </Button>
          </form>
        )}
      </div>
    </div>
  );
};

export default ActivatePage;

